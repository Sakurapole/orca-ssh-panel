import { atom, Badge, Button, Card, Heading, plugin, Progress, read, Row, Select, set, Stack, Table, Text, type PanelContext } from 'orca'
import type { Metrics, Workspace } from './protocol'

const workspaces = atom<Workspace[]>('workspaces', [])
const selectedId = atom<string>('selected-workspace', '')
const selectedTerminalId = atom<string>('selected-terminal', '')
const metrics = atom<Metrics | null>('metrics', null)
const status = atom<string>('status', 'Loading SSH workspaces…')
const error = atom<string | null>('error', null)

const errorText: Record<string, string> = {
  'no-ssh-workspace': 'No SSH workspace or identifiable SSH terminal is available. Open an SSH terminal, then refresh.',
  'terminal-error': 'The metrics terminal failed.',
  timeout: 'The metrics terminal timed out.',
  'empty-data': 'The SSH host returned no complete metrics.',
  'invalid-data': 'The SSH host returned invalid metrics.'
}

async function loadWorkspaces(): Promise<void> {
  try {
    const result = await plugin.request('workspaces.list')
    set(workspaces, result.workspaces)
    const preferred = result.focusedId ?? result.workspaces[0]?.id ?? ''
    set(selectedId, preferred)
    const preferredWorkspace = result.workspaces.find((item) => item.id === preferred)
    const preferredTerminal = preferredWorkspace?.terminals.find((item) => item.sshLikely) ?? null
    set(selectedTerminalId, preferredTerminal?.id ?? '')
    if (!preferred) set(status, 'No SSH workspace')
  } catch {
    set(error, 'Unable to list workspaces')
  }
}

async function refresh(): Promise<void> {
  set(status, 'Refreshing…')
  set(error, null)
  try {
    const result = await plugin.request('metrics.refresh', { workspaceId: read(selectedId), terminalId: read(selectedTerminalId) })
    set(metrics, result.metrics)
    if (result.workspace && result.workspace.id !== read(selectedId)) {
      set(selectedId, result.workspace.id)
      const preferredTerminal = result.workspace.terminals.find((item) => item.sshLikely)
      set(selectedTerminalId, preferredTerminal?.id ?? '')
    }
    if (result.error) {
      set(error, errorText[result.error] ?? 'Unable to read metrics')
      set(status, 'Refresh failed')
    } else set(status, 'Updated just now')
  } catch {
    set(metrics, null)
    set(error, 'Worker request failed')
    set(status, 'Refresh failed')
  }
}

export function setup(ctx: PanelContext): void {
  void loadWorkspaces().then(refresh)
  ctx.subscriptions.push(plugin.on('workspace.changed', () => void loadWorkspaces()))
}

export default function Panel() {
  const list = read(workspaces)
  const selected = read(selectedId)
  const selectedWorkspace = list.find((item) => item.id === selected)
  const data = read(metrics)
  const rows = data?.processes.map((process) => ({ key: process.pid, cells: [process.pid, process.command, `${process.cpu}%`, `${process.memory}%`] })) ?? []
  const networkRows = data?.network.map((item) => ({ key: item.interface, cells: [item.interface, item.received, item.sent] })) ?? []
  return (
    <Stack gap="md">
      <Row justify="between"><Heading>SSH resources</Heading><Badge tone={read(error) ? 'danger' : 'success'}>{read(status)}</Badge></Row>
      <Select label="SSH workspace" value={selected} options={list.map((item) => ({ value: item.id, label: `${item.name} · ${item.hostId}` }))} placeholder="Select an SSH workspace" onChange={(value) => {
        set(selectedId, value)
        const nextWorkspace = list.find((item) => item.id === value)
        set(selectedTerminalId, nextWorkspace?.terminals.find((item) => item.sshLikely)?.id ?? '')
      }} />
      {selectedWorkspace?.kind === 'ssh-terminal' && <Select label="SSH terminal" value={read(selectedTerminalId)} options={selectedWorkspace.terminals.map((item) => ({ value: item.id, label: `${item.title ?? item.id}${item.currentWorkspace ? ' · 当前工作区终端' : ''}` }))} onChange={(value) => set(selectedTerminalId, value)} />}
      <Button onPress={() => void refresh()} disabled={!selected || (selectedWorkspace?.kind === 'ssh-terminal' && !read(selectedTerminalId))}>Refresh</Button>
      {read(error) && <Text muted>{read(error)}</Text>}
      {data && <>
        <Card title="CPU"><Text>{data.cpu}</Text></Card>
        <Card title="Memory"><Text>{data.memory}</Text></Card>
        <Card title="Disk"><Text>{data.disk}</Text></Card>
        <Card title="Processes"><Table label="Processes" columns={[{ key: 'pid', label: 'PID' }, { key: 'command', label: 'Command' }, { key: 'cpu', label: 'CPU' }, { key: 'memory', label: 'Memory' }]} rows={rows} emptyText="No process data" maxHeight="240px" /></Card>
        <Card title="Network"><Table label="Network" columns={[{ key: 'interface', label: 'Interface' }, { key: 'received', label: 'Received' }, { key: 'sent', label: 'Sent' }]} rows={networkRows} emptyText="No network data" maxHeight="180px" /></Card>
      </>}
      {!data && !read(error) && <Progress label="Waiting for metrics" />}
    </Stack>
  )
}
