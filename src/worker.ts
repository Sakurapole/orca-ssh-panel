import type { OrcaWorkerApi } from 'orca/worker'
import { COMMAND, completeBody, parseMetrics } from './collector'
import type { Diagnostic, Discovery, Projection, RefreshResult, Stage, Target } from './protocol'

type Workspace = { id: string; name: string; projectId?: string | null; project?: string | null; path: string; hostId: string | null }
type Project = { id: string; name: string; hostId: string | null }
type RoutedTarget = Target & { workspaceId: string }
const READ_TIMEOUT_MS = 15000

const keys = new Map<string, string>()
function key(value: string): string {
  const known = keys.get(value)
  if (known) return known
  const token = crypto.randomUUID()
  keys.set(value, token)
  return token
}

function remoteKind(host: string | null | undefined): Target['host'] | null {
  if (host?.startsWith('ssh:') && host.length > 4) return 'ssh'
  if (host?.startsWith('runtime:') && host.length > 8) return 'runtime'
  return null
}

// v1.4.308 canonicalWorktreeIdentity encodes executionHostId and instanceId,
// independently of the mutable repoId::path locator. The plugin projection adds identity:.
// For a legacy raw focused locator, match the exact project ID + path only if unique.
function identityHost(id: string): string | null {
  const match = /^identity:wt2:([^:]+):[^:]+$/.exec(id)
  if (!match) return null
  try { return decodeURIComponent(match[1]) } catch { return null }
}

function focusMatches(id: string, row: Workspace): boolean {
  if (id === row.id) return true
  if (id.startsWith('identity:') || id.startsWith('folder:')) return false
  return Boolean(identityHost(row.id) && row.projectId && id === row.projectId + '::' + row.path)
}

function route(row: Workspace, projects: Project[], incompleteProjects: boolean): RoutedTarget | null {
  const qualifiedHost = identityHost(row.id)
  const recordedHost = row.hostId ?? qualifiedHost
  const matches = projects.filter(item => item.id === row.projectId)
  const matchingHost = recordedHost ? matches.filter(item => item.hostId === recordedHost) : matches
  if (matches.length && matchingHost.length !== 1) return null
  if (!recordedHost && incompleteProjects) return null
  const project = matchingHost[0]
  // workspace.list preserves the optional recorded host; project.list projects the
  // authoritative executionHostId/legacy connectionId. Conflicting evidence is unsafe.
  const hosts = [row.hostId, project?.hostId, qualifiedHost].filter((host): host is string => Boolean(host))
  if (new Set(hosts).size !== 1) return null
  const host = remoteKind(hosts[0])
  if (!host) return null
  return { id: key(row.id + '\0' + hosts[0]), workspaceId: row.id, label: [project?.name ?? row.project, row.name, hosts[0]].filter(Boolean).join(' · '), host }
}

function codeOf(error: unknown): string {
  const code = (error as { code?: unknown } | null)?.code
  // Only known host error identifiers reach diagnostics, never messages/paths.
  const allowed = ['invalid_request', 'invalid_params', 'unknown_method', 'capability_denied', 'consent_required', 'not_permitted', 'rate_limited', 'unavailable', 'action_failed', 'cancelled', 'timeout', 'conflict', 'too_large']
  return typeof code === 'string' && allowed.includes(code) ? code : 'unexpected_error'
}

export default function activate(orca: OrcaWorkerApi): void {
  function failure(stage: Stage, code: string): Diagnostic {
    orca.log(`ssh-resource-panel stage=${stage} code=${code}`)
    return { stage, code }
  }

  async function discover(): Promise<{ output: Discovery; routes: RoutedTarget[] }> {
    let stage: Stage = 'discover'
    try {
      const [contextResult, listedResult, projectResult] = await Promise.allSettled([
        orca.host.call('workspace.readContext', {}),
        orca.host.call('workspace.list', {}),
        orca.host.call('project.list', {})
      ])
      if (listedResult.status === 'rejected') throw listedResult.reason
      const listed = listedResult.value
      const context = contextResult.status === 'fulfilled' ? contextResult.value : null
      const projects = projectResult.status === 'fulfilled' ? projectResult.value : { projects: [], truncated: true }
      const apiFailure = contextResult.status === 'rejected' ? contextResult.reason : projectResult.status === 'rejected' ? projectResult.reason : null
      stage = 'mapping'
      const rowCounts = new Map<string, number>()
      for (const row of listed.workspaces) rowCounts.set(row.id, (rowCounts.get(row.id) ?? 0) + 1)
      const routes = listed.workspaces.flatMap(row => {
        // Raw selectors (including folder:<id>) must not name host twins omitted from a page.
        if (rowCounts.get(row.id) !== 1 || (listed.truncated && !identityHost(row.id))) return []
        const target = route(row, projects.projects, projects.truncated)
        return target ? [target] : []
      })
      const focusId = context?.workspaceId
      const focusKey = key(context ? focusId ?? 'missing-context-id' : 'none')
      const focusType = !context ? 'none' : !focusId ? 'missing' : focusId.startsWith('identity:') ? 'identity' : focusId.startsWith('folder:') ? 'folder' : 'raw'
      const matches = focusId ? listed.workspaces.filter(row => focusMatches(focusId, row)) : []
      const match = matches.length === 1 ? matches[0] : undefined
      const focused = match && (!listed.truncated || Boolean(focusId && identityHost(focusId)))
        ? routes.find(target => target.workspaceId === match.id)
        : undefined
      const projection: Projection = {
        workspaceCount: listed.workspaces.length,
        remoteWorkspaceCount: listed.workspaces.filter(row => remoteKind(row.hostId)).length,
        projectCount: projects.projects.length,
        remoteProjectCount: projects.projects.filter(row => remoteKind(row.hostId)).length,
        focusType,
        focusMatches: matches.length,
        focusWorkspaceHost: matches.length > 1 ? 'ambiguous' : !match ? 'unlisted' :
          !match.hostId ? 'missing' : match.hostId === 'local' ? 'local' : remoteKind(match.hostId) ?? 'unknown',
        focusProjectLink: !match?.projectId ? 'absent' : projects.projects.some(row => row.id === match.projectId) ? 'listed' : 'unlisted',
        workspacesTruncated: listed.truncated,
        projectsTruncated: projects.truncated
      }
      let diagnostic: Diagnostic | null = null
      if (apiFailure) diagnostic = failure('discover', codeOf(apiFailure))
      else if (!focused) {
        let reason: string
        if (!context) reason = 'no_focus'
        else if (!focusId) reason = 'focus_id_missing'
        else if (matches.length > 1) reason = 'focus_ambiguous'
        else if (focusType === 'folder' && !match) reason = listed.truncated ? 'focus_folder_list_incomplete' : 'focus_folder_not_listed'
        else if (focusType === 'folder' && match && !match.hostId && !match.projectId) reason = 'focus_folder_host_missing'
        else if (!match) reason = 'focus_unmapped'
        else if (match.hostId === 'local' || identityHost(match.id) === 'local') reason = 'focus_local'
        else if (listed.truncated || projects.truncated) reason = 'host_projection_incomplete'
        else reason = 'remote_host_unconfirmed'
        diagnostic = failure('mapping', reason)
        orca.log(`ssh-resource-panel projection=${JSON.stringify(projection)}`)
      }
      return { output: { targets: routes.map(({ workspaceId: _, ...target }) => target), focusedId: focused?.id ?? null, focusKey, diagnostic, projection }, routes }
    } catch (error) {
      return { output: { targets: [], focusedId: null, focusKey: '', diagnostic: failure(stage, codeOf(error)), projection: null }, routes: [] }
    }
  }

  orca.panels.handle('targets.discover', async () => (await discover()).output)
  orca.panels.handle('metrics.refresh', async (input): Promise<RefreshResult> => {
    const result: RefreshResult = { metrics: null, diagnostic: null, cleanup: null }
    let stage: Stage = 'mapping'
    let terminalId: string | undefined
    let readDeadline = Infinity
    const progress = (next: Stage) => {
      orca.panels.post('metrics.stage', { requestId: input.requestId, stage: next })
    }
    try {
      if (!input?.targetId || !input.focusKey) {
        result.diagnostic = failure(stage, 'target_required')
        return result
      }
      const { output, routes } = await discover()
      const target = routes.find(item => item.id === input.targetId)
      if (!target || output.focusKey !== input.focusKey || (input.manual !== true && output.focusedId !== target.id)) {
        result.diagnostic = output.diagnostic?.stage === 'discover' ? output.diagnostic : failure(stage, 'target_changed')
        return result
      }
      stage = 'start'
      progress(stage)
      const created = await orca.host.call('terminal.create', { workspaceId: target.workspaceId, title: 'SSH resource metrics', command: COMMAND })
      terminalId = created.terminalId
      stage = 'read'
      progress(stage)
      const deadline = Date.now() + READ_TIMEOUT_MS
      readDeadline = deadline
      let body: string | null = null
      while (Date.now() < deadline) {
        const signal = AbortSignal.timeout(Math.max(1, deadline - Date.now()))
        const response = await orca.host.call('terminal.read', { terminalId, maxLines: 2000 }, { signal })
        body = completeBody(response.lines)
        if (body !== null) break
        await new Promise(resolve => setTimeout(resolve, 150))
      }
      if (body === null) {
        result.diagnostic = failure(stage, 'read_timeout')
        return result
      }
      stage = 'parse'
      progress(stage)
      result.metrics = parseMetrics(body)
      if (!result.metrics) result.diagnostic = failure(stage, 'empty_or_invalid_data')
      else if (result.metrics.missing.length) result.diagnostic = failure(stage, 'partial_data')
      return result
    } catch (error) {
      result.diagnostic = failure(stage, stage === 'read' && (codeOf(error) === 'timeout' || Date.now() >= readDeadline) ? 'read_timeout' : codeOf(error))
      return result
    } finally {
      if (terminalId) {
        try { await orca.host.call('terminal.close', { terminalId }) }
        catch (error) { result.cleanup = failure('cleanup', codeOf(error)) }
      }
    }
  })
}
