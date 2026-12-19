export type Terminal = { id: string; title?: string; sshLikely?: boolean; currentWorkspace?: boolean }

export type Workspace = {
  id: string
  name: string
  path: string
  branch: string | null
  hostId: string | null
  kind: 'remote-workspace' | 'ssh-terminal'
  terminals: Terminal[]
}

export type Metrics = {
  cpu: string
  memory: string
  disk: string
  processes: Array<{ pid: string; command: string; cpu: string; memory: string }>
  network: Array<{ interface: string; received: string; sent: string }>
}

export type RefreshResult = {
  workspace: Workspace | null
  metrics: Metrics | null
  error?: 'no-ssh-workspace' | 'terminal-error' | 'timeout' | 'empty-data' | 'invalid-data'
}

declare module 'orca' {
  interface PluginRequests {
    'workspaces.list': { output: { workspaces: Workspace[]; focusedId: string | null } }
    'metrics.refresh': { input: { workspaceId?: string; terminalId?: string }; output: RefreshResult }
  }
}
