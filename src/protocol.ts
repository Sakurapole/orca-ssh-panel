export type Target = { id: string; label: string; host: 'ssh' | 'runtime' }
export type Stage = 'discover' | 'mapping' | 'start' | 'read' | 'parse' | 'cleanup'
export type Diagnostic = { stage: Stage; code: string }
export type Projection = {
  workspaceCount: number
  remoteWorkspaceCount: number
  projectCount: number
  remoteProjectCount: number
  focusType: 'none' | 'missing' | 'identity' | 'folder' | 'raw' | 'unknown'
  focusMatches: number
  focusWorkspaceHost: 'unlisted' | 'ambiguous' | 'missing' | 'local' | 'ssh' | 'runtime' | 'unknown'
  focusProjectLink: 'absent' | 'unlisted' | 'listed'
  workspacesTruncated: boolean
  projectsTruncated: boolean
}
export type Discovery = {
  targets: Target[]
  focusedId: string | null
  focusKey: string
  diagnostic: Diagnostic | null
  projection: Projection | null
}
export type Metrics = {
  cpu: number | null
  memory: { used: number; total: number } | null
  disk: { used: number; total: number } | null
  processes: Array<{ pid: number; command: string; cpu: number; memory: number }>
  network: Array<{ name: string; received: number; sent: number; receiveRate: number; sendRate: number }>
  missing: string[]
}
export type RefreshResult = { metrics: Metrics | null; diagnostic: Diagnostic | null; cleanup: Diagnostic | null }

declare module 'orca' {
  interface PluginRequests {
    'targets.discover': { output: Discovery }
    'metrics.refresh': { input: { targetId: string; focusKey: string; manual: boolean; requestId: number }; output: RefreshResult }
  }
  interface PluginPanelEvents {
    'metrics.stage': { requestId: number; stage: Stage }
  }
}
