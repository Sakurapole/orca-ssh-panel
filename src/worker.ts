import type { OrcaWorkerApi } from 'orca/worker'
import type { Metrics, RefreshResult, Workspace } from './protocol'

const COMMAND = `printf '%s\\n' '__ORCA_METRICS__'; uptime; free -m; df -Pm /; ps -eo pid,comm,pcpu,pmem --sort=-pcpu | head -n 6; cat /proc/net/dev`
const MAX_WAIT_MS = 5000

function isSsh(workspace: Workspace): boolean {
  return typeof workspace.hostId === 'string' && workspace.hostId.startsWith('ssh:')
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
  return { cpu: load, memory: memory.replace(/^Mem:\s*/, ''), disk: disk, processes, network }
}

async function readUntil(orca: OrcaWorkerApi, terminalId: string): Promise<string[]> {
  const deadline = Date.now() + MAX_WAIT_MS
  let latest: string[] = []
  while (Date.now() < deadline) {
    const result = await orca.host.call('terminal.read', { terminalId, maxLines: 200 }) as { lines: string[] }
    latest = result.lines
    if (latest.some((line) => line.trim() === '__ORCA_METRICS__') && latest.length > 4) return latest
    await new Promise((resolve) => setTimeout(resolve, 100))
  }
  throw new Error('timeout')
}

export default function activate(orca: OrcaWorkerApi): void {
  orca.panels.handle('workspaces.list', async () => {
    const [listed, context] = await Promise.all([
      orca.host.call('workspace.list', {}) as Promise<{ workspaces: Workspace[] }>,
      orca.host.call('workspace.readContext', {}) as Promise<{ workspaceId?: string } | null>
    ])
    const workspaces = listed.workspaces.filter(isSsh)
    return { workspaces, focusedId: context?.workspaceId && workspaces.some((item) => item.id === context.workspaceId) ? context.workspaceId : null }
  })

  orca.panels.handle('metrics.refresh', async ({ workspaceId }: { workspaceId?: string }): Promise<RefreshResult> => {
    const listed = await orca.host.call('workspace.list', {}) as { workspaces: Workspace[] }
    const workspaces = listed.workspaces.filter(isSsh)
    if (!workspaces.length) return { workspace: null, metrics: null, error: 'no-ssh-workspace' }
    const workspace = workspaces.find((item) => item.id === workspaceId) ?? workspaces[0]
    let terminalId: string | undefined
    try {
      const created = await orca.host.call('terminal.create', { workspaceId: workspace.id, title: 'SSH resource metrics', command: COMMAND }) as { terminalId: string }
      terminalId = created.terminalId
      const lines = await readUntil(orca, terminalId)
      const metrics = parseMetrics(lines)
      return metrics ? { workspace, metrics } : { workspace, metrics: null, error: 'empty-data' }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      return { workspace, metrics: null, error: message === 'timeout' ? 'timeout' : 'terminal-error' }
    } finally {
      if (terminalId) {
        try { await orca.host.call('terminal.close', { terminalId }) } catch { /* terminal may already be gone */ }
      }
    }
  })
}
