import type { OrcaWorkerApi } from 'orca/worker'
import type { Metrics, RefreshResult, Terminal, Workspace } from './protocol'

const COMMAND = `printf '%s\\n' '__ORCA_METRICS__'; uptime; free -m; df -Pm /; ps -eo pid,comm,pcpu,pmem --sort=-pcpu | head -n 6; cat /proc/net/dev`
const MAX_WAIT_MS = 5000

function looksLikeSshTerminal(terminal: Terminal): boolean {
  return typeof terminal.title === 'string' && /(^|[\s:[(])(ssh|remote)([\s:])|@[^\s]+/i.test(terminal.title)
}

function parseMetrics(lines: string[]): Metrics | null {
  const marker = lines.findIndex((line) => line.trim() === '__ORCA_METRICS__')
  if (marker < 0) return null
  const body = lines.slice(marker + 1).map((line) => line.trim()).filter(Boolean)
  const memory = body.find((line) => line.startsWith('Mem:'))
  const disk = body.find((line) => /^\/dev\/\S+\s+\d+/.test(line))
  const processes = body.filter((line) => /^\d+\s+\S+\s+\d/.test(line)).slice(0, 5).map((line) => {
    const [pid, command, cpu, memoryUse] = line.split(/\s+/)
    return { pid, command, cpu, memory: memoryUse }
  })
  const network = body.filter((line) => /^[\w.-]+:\s+\d+/.test(line)).map((line) => {
    const [name, values] = line.split(':')
    const numbers = values.trim().split(/\s+/)
    return { interface: name, received: numbers[0] ?? '0', sent: numbers[8] ?? '0' }
  })
  const load = body.find((line) => line.includes('load average'))?.match(/load average[s]?:\s*([^,]+)/)?.[1]
  if (!memory || !disk || !load) return null
  return { cpu: load, memory: memory.replace(/^Mem:\s*/, ''), disk, processes, network }
}

async function readUntil(orca: OrcaWorkerApi, terminalId: string): Promise<string[]> {
  const deadline = Date.now() + MAX_WAIT_MS
  while (Date.now() < deadline) {
    const result = await orca.host.call('terminal.read', { terminalId, maxLines: 200 }) as { lines: string[] }
    if (result.lines.some((line) => line.trim() === '__ORCA_METRICS__')) return result.lines
    await new Promise((resolve) => setTimeout(resolve, 100))
  }
  throw new Error('timeout')
}

async function terminalsFor(orca: OrcaWorkerApi, workspaceId: string): Promise<Terminal[]> {
  try {
    const result = await orca.host.call('terminal.list', { workspaceId }) as { terminals: Terminal[] }
    return result.terminals ?? []
  } catch {
    return []
  }
}

function orderTerminals(terminals: Terminal[], currentIds: Set<string>): Terminal[] {
  return terminals.map((terminal) => ({ ...terminal, sshLikely: looksLikeSshTerminal(terminal), currentWorkspace: currentIds.has(terminal.id) })).sort((a, b) => Number(Boolean(b.sshLikely)) - Number(Boolean(a.sshLikely)))
}

export default function activate(orca: OrcaWorkerApi): void {
  orca.panels.handle('workspaces.list', async () => {
    const [listed, context] = await Promise.all([
      orca.host.call('workspace.list', {}) as Promise<{ workspaces: Array<Omit<Workspace, 'kind' | 'terminals'>> }>,
      orca.host.call('workspace.readContext', {}) as Promise<{ workspaceId?: string; terminals?: Terminal[] } | null>
    ])
    const focusedId = context?.workspaceId ?? null
    const candidates: Workspace[] = []
    for (const item of listed.workspaces) {
      const terminals = await terminalsFor(orca, item.id)
      const focusedTerminals = item.id === focusedId ? context?.terminals ?? [] : []
      const allTerminals = orderTerminals([...terminals, ...focusedTerminals.filter((candidate) => !terminals.some((terminal) => terminal.id === candidate.id))], new Set(focusedTerminals.map((terminal) => terminal.id)))
      if (item.hostId?.startsWith('ssh:')) candidates.push({ ...item, kind: 'remote-workspace', terminals: allTerminals })
      else {
        const sshTerminals = allTerminals.filter((terminal) => terminal.sshLikely)
        if (sshTerminals.length || item.id === focusedId) candidates.push({ ...item, kind: 'ssh-terminal', terminals: allTerminals })
      }
    }
    return { workspaces: candidates, focusedId: candidates.some((item) => item.id === focusedId) ? focusedId : null }
  })

  orca.panels.handle('metrics.refresh', async ({ workspaceId, terminalId }: { workspaceId?: string; terminalId?: string }): Promise<RefreshResult> => {
    const discovered = await (async () => {
      const result = await orca.host.call('workspace.list', {}) as { workspaces: Array<Omit<Workspace, 'kind' | 'terminals'>> }
      const context = await orca.host.call('workspace.readContext', {}) as { workspaceId?: string; terminals?: Terminal[] } | null
      const candidates: Workspace[] = []
      for (const item of result.workspaces) {
        const listed = await terminalsFor(orca, item.id)
        const current = item.id === context?.workspaceId ? context?.terminals ?? [] : []
        const merged = orderTerminals([...listed, ...current.filter((t) => !listed.some((x) => x.id === t.id))], new Set(current.map((terminal) => terminal.id)))
        if (item.hostId?.startsWith('ssh:')) candidates.push({ ...item, kind: 'remote-workspace', terminals: merged })
        else {
          const ssh = merged.filter((terminal) => terminal.sshLikely)
          if (ssh.length || item.id === context?.workspaceId) candidates.push({ ...item, kind: 'ssh-terminal', terminals: merged })
        }
      }
      return candidates
    })()
    if (!discovered.length) return { workspace: null, metrics: null, error: 'no-ssh-workspace' }
    const workspace = discovered.find((item) => item.id === workspaceId) ?? discovered[0]
    let activeTerminalId = terminalId && workspace.terminals.some((item) => item.id === terminalId) ? terminalId : workspace.terminals[0]?.id
    let createdTerminal = false
    try {
      if (workspace.kind === 'remote-workspace') {
        const created = await orca.host.call('terminal.create', { workspaceId: workspace.id, title: 'SSH resource metrics', command: COMMAND }) as { terminalId: string }
        activeTerminalId = created.terminalId
        createdTerminal = true
      } else if (activeTerminalId) {
        await orca.host.call('terminal.sendText', { terminalId: activeTerminalId, text: COMMAND, enter: true })
      }
      if (!activeTerminalId) return { workspace, metrics: null, error: 'terminal-error' }
      const metrics = parseMetrics(await readUntil(orca, activeTerminalId))
      return metrics ? { workspace, metrics } : { workspace, metrics: null, error: 'empty-data' }
    } catch (error) {
      return { workspace, metrics: null, error: error instanceof Error && error.message === 'timeout' ? 'timeout' : 'terminal-error' }
    } finally {
      if (createdTerminal && activeTerminalId) {
        try { await orca.host.call('terminal.close', { terminalId: activeTerminalId }) } catch { /* terminal may already be gone */ }
      }
    }
  })
}
