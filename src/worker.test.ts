import { assert, hostError, mockHost, mountWorker, test } from 'orca/testing'
import * as main from './worker'
import { BEGIN, COMMAND, END, completeBody, parseMetrics } from './collector'

const ssh = { id: 'identity:wt2:ssh%3Aserver:instance', kind: 'worktree', name: 'Project', projectId: 'repo', path: '/project', branch: 'main', hostId: null }
const runtime = { ...ssh, id: 'identity:wt2:runtime%3Apaired:instance', projectId: 'paired', hostId: 'runtime:paired' }
const folder = { ...ssh, id: 'folder:folder-1', kind: 'folder', projectId: null, hostId: 'ssh:server' }
const local = { ...ssh, id: 'identity:wt2:local:instance', hostId: 'local', projectId: 'local' }
const project = { id: 'repo', name: 'Saved project', kind: 'git', hostId: 'ssh:server', path: '/project' }
const projects = [project, { ...project, id: 'paired', hostId: 'runtime:paired' }, { ...project, id: 'local', hostId: 'local' }]
const lines = [BEGIN, '@C|12.5;', '@M|1024|2048;', '@D|4096|8192;', '@P|1|init|0.1|0.2;', '@N|eth0|100|200|10|20;', END]

function fixture(workspaces: Array<Omit<typeof ssh, "hostId" | "projectId"> & { hostId: string | null; projectId: string | null }> = [ssh], focus: string | null = ssh.id, overrides: Record<string, unknown> = {}) {
  return mockHost({ results: {
    'workspace.list': { workspaces, truncated: false },
    'project.list': { projects, truncated: false },
    'workspace.readContext': focus === null ? null : { workspaceId: focus, displayName: 'Project', branch: 'main', terminals: [] },
    'terminal.create': { terminalId: 'owned' },
    'terminal.read': { lines, truncated: false },
    'terminal.close': { closed: true },
    ...overrides
  } })
}

test('maps an SSH project even without workspace hostId or existing terminals', async () => {
  const host = fixture()
  const worker = await mountWorker(main, { host })
  const found = await worker.request('targets.discover')
  assert.equal(found.targets.length, 1)
  assert.equal(found.focusedId, found.targets[0].id)
  const result = await worker.request('metrics.refresh', { targetId: found.focusedId!, focusKey: found.focusKey, manual: false, requestId: 1 })
  assert.equal(result.metrics?.cpu, 12.5)
  assert.deepEqual(host.callsOf('terminal.create')[0], { workspaceId: ssh.id, title: 'SSH resource metrics', command: COMMAND })
  assert.deepEqual(host.callsOf('terminal.close')[0], { terminalId: 'owned' })
  assert.equal(host.callsOf('terminal.sendText').length, 0)
  assert.deepEqual(worker.refusals, [])
  await worker.deactivate()
})

test('maps paired runtime and remote folders with no existing terminals', async () => {
  for (const row of [runtime, folder]) {
    const host = fixture([row], row.id)
    const worker = await mountWorker(main, { host })
    const found = await worker.request('targets.discover')
    assert.equal(found.focusedId, found.targets[0].id)
    assert.equal(found.targets[0].host, row === runtime ? 'runtime' : 'ssh')
    await worker.deactivate()
  }
})

test('matches raw repoId::path against projected identity only when unique', async () => {
  const worker = await mountWorker(main, { host: fixture([ssh], 'repo::/project') })
  const found = await worker.request('targets.discover')
  assert.equal(found.focusedId, found.targets[0].id)
  await worker.deactivate()
  const twin = { ...ssh, id: 'identity:wt2:local:other', hostId: 'local' }
  const ambiguous = await mountWorker(main, { host: fixture([ssh, twin], 'repo::/project') })
  assert.equal((await ambiguous.request('targets.discover')).focusedId, null)
  await ambiguous.deactivate()
})

test('does not fall back to first remote when focused locally, or collect without explicit target', async () => {
  const host = fixture([ssh, local], local.id)
  const worker = await mountWorker(main, { host })
  const found = await worker.request('targets.discover')
  assert.equal(found.focusedId, null)
  const rejected = await worker.request('metrics.refresh', { targetId: found.targets[0].id, focusKey: found.focusKey, manual: false, requestId: 1 })
  assert.equal(rejected.diagnostic?.code, 'target_changed')
  const required = await worker.request('metrics.refresh', { targetId: '', focusKey: found.focusKey, manual: false, requestId: 2 })
  assert.equal(required.diagnostic?.code, 'target_required')
  assert.equal(host.callsOf('terminal.create').length, 0)
  const selected = await worker.request('metrics.refresh', { targetId: found.targets[0].id, focusKey: found.focusKey, manual: true, requestId: 3 })
  assert.equal(selected.metrics?.cpu, 12.5)
  await worker.deactivate()
})

test('cleans up owned terminal after API failure and sanitizes logs', async () => {
  const host = fixture([ssh], ssh.id, { 'terminal.read': () => { throw hostError('action_failed', 'private /path secret') } })
  const worker = await mountWorker(main, { host })
  const found = await worker.request('targets.discover')
  const result = await worker.request('metrics.refresh', { targetId: found.focusedId!, focusKey: found.focusKey, manual: false, requestId: 1 })
  assert.deepEqual(result.diagnostic, { stage: 'read', code: 'action_failed' })
  assert.deepEqual(host.callsOf('terminal.close')[0], { terminalId: 'owned' })
  assert.equal(worker.logs.some(log => log.includes('secret')), false)
  await worker.deactivate()
})

test('waits for complete delimited output; command echo cannot match; PTY wraps and partial data parse', () => {
  assert.equal(completeBody([COMMAND]), null)
  assert.equal(completeBody(lines.slice(0, -1)), null)
  const wrapped = [BEGIN.slice(0, 10), BEGIN.slice(10), '@C|12.', '5;\r', '@D|4096|8192;', END]
  const metrics = parseMetrics(completeBody(wrapped)!)
  assert.equal(metrics?.cpu, 12.5)
  assert.equal(metrics?.disk?.used, 4096)
  assert.ok(metrics?.missing.includes('内存'))
})

test('rejects a stale target after focus changes and never launches on the replacement host', async () => {
  let focus = ssh.id
  const host = fixture([ssh, runtime], ssh.id, { 'workspace.readContext': () => ({ workspaceId: focus, displayName: 'Project', branch: 'main', terminals: [] }) })
  const worker = await mountWorker(main, { host })
  const found = await worker.request('targets.discover')
  focus = runtime.id
  const result = await worker.request('metrics.refresh', { targetId: found.focusedId!, focusKey: found.focusKey, manual: false, requestId: 1 })
  assert.equal(result.diagnostic?.code, 'target_changed')
  assert.equal(host.callsOf('terminal.create').length, 0)
  await worker.deactivate()
})

test('waits for a second read with the completion marker and cleans up after read timeout', async () => {
  let reads = 0
  const host = fixture([ssh], ssh.id, { 'terminal.read': () => ({ lines: ++reads === 1 ? lines.slice(0, -1) : lines, truncated: false }) })
  const worker = await mountWorker(main, { host })
  const found = await worker.request('targets.discover')
  const input = { targetId: found.focusedId!, focusKey: found.focusKey, manual: false, requestId: 1 }
  assert.equal((await worker.request('metrics.refresh', input)).metrics?.cpu, 12.5)
  assert.equal(reads, 2)
  assert.equal(host.callsOf('terminal.close').length, 1)
  host.respond('terminal.read', () => { throw hostError('timeout', 'hidden') })
  const timedOut = await worker.request('metrics.refresh', input)
  assert.deepEqual(timedOut.diagnostic, { stage: 'read', code: 'read_timeout' })
  assert.equal(host.callsOf('terminal.close').length, 2)
  await worker.deactivate()
})

test('exposes confirmed remote candidates when focus API fails', async () => {
  const worker = await mountWorker(main, { host: fixture([ssh], ssh.id, { 'workspace.readContext': () => { throw hostError('unavailable') } }) })
  const found = await worker.request('targets.discover')
  assert.equal(found.focusedId, null)
  assert.equal(found.targets.length, 1)
  assert.deepEqual(found.diagnostic, { stage: 'discover', code: 'unavailable' })
  await worker.deactivate()
})

test('project host maps a legacy workspace with missing host metadata', async () => {
  const row = { ...ssh, id: 'repo::/project' }
  const host = fixture([row], row.id)
  const worker = await mountWorker(main, { host })
  const found = await worker.request('targets.discover')
  assert.equal(found.focusedId, found.targets[0].id)
  await worker.deactivate()
})

test('Windows SSH screenshot shape distinguishes a missing folder row from missing host metadata', async () => {
  const focus = 'folder:remote-folder'
  const windowsRows = Array.from({ length: 24 }, (_, index) => ({
    ...folder, id: `folder:local-${index}`, path: `C:\\Projects\\local-${index}`, hostId: null
  }))
  for (const hasFocusRow of [false, true]) {
    const rows = hasFocusRow ? [...windowsRows.slice(1), { ...folder, id: focus, hostId: null }] : windowsRows
    const host = fixture(rows, focus, { 'project.list': { projects: [], truncated: false } })
    const worker = await mountWorker(main, { host })
    const found = await worker.request('targets.discover')
    assert.deepEqual(found.targets, [])
    assert.equal(found.focusedId, null)
    assert.equal(found.diagnostic?.code, hasFocusRow ? 'focus_folder_host_missing' : 'focus_folder_not_listed')
    assert.equal(found.projection?.workspaceCount, 24)
    assert.equal(found.projection?.focusType, 'folder')
    assert.equal(found.projection?.focusMatches, hasFocusRow ? 1 : 0)
    assert.equal(found.projection?.focusWorkspaceHost, hasFocusRow ? 'missing' : 'unlisted')
    assert.equal(found.projection?.remoteProjectCount, 0)
    assert.equal(host.callsOf('terminal.create').length, 0)
    assert.ok(worker.logs.some(log => log.includes('"focusType":"folder"')))
    assert.ok(worker.logs.every(log => !log.includes('Projects') && !log.includes('remote-folder')))
    await worker.deactivate()
  }
})

test('explicitly registered SSH folder works even when project.list has zero remote repositories', async () => {
  const host = fixture([folder], folder.id, { 'project.list': { projects: [], truncated: false } })
  const worker = await mountWorker(main, { host })
  const found = await worker.request('targets.discover')
  assert.equal(found.focusedId, found.targets[0].id)
  assert.equal(found.projection?.focusWorkspaceHost, 'ssh')
  assert.equal(found.projection?.remoteProjectCount, 0)
  const result = await worker.request('metrics.refresh', { targetId: found.focusedId!, focusKey: found.focusKey, manual: false, requestId: 1 })
  assert.equal(result.metrics?.cpu, 12.5)
  assert.deepEqual(host.callsOf('terminal.create')[0], { workspaceId: folder.id, title: 'SSH resource metrics', command: COMMAND })
  await worker.deactivate()
})

test('does not use an unqualified folder from a truncated list', async () => {
  const host = fixture([folder], folder.id, { 'workspace.list': { workspaces: [folder], truncated: true } })
  const worker = await mountWorker(main, { host })
  const found = await worker.request('targets.discover')
  assert.equal(found.focusedId, null)
  assert.deepEqual(found.targets, [])
  assert.equal(found.diagnostic?.code, 'host_projection_incomplete')
  await worker.deactivate()
})

test('does not infer a folder host from a same-path remote project', async () => {
  const row = { ...folder, hostId: null }
  const worker = await mountWorker(main, { host: fixture([row], row.id) })
  const found = await worker.request('targets.discover')
  assert.equal(found.projection?.remoteProjectCount, 2)
  assert.equal(found.focusedId, null)
  assert.equal(found.diagnostic?.code, 'focus_folder_host_missing')
  await worker.deactivate()
})
