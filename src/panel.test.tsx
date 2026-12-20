import { assert, mockHost, mount, test } from 'orca/testing'
import * as panel from './panel'
import type { Discovery, RefreshResult } from './protocol'

const empty: Discovery = { targets: [], focusedId: null, focusKey: 'none', diagnostic: { stage: 'mapping', code: 'no_focus' }, projection: null }
const found: Discovery = { targets: [{ id: 'remote', label: 'Server · Project', host: 'ssh' }], focusedId: 'remote', focusKey: 'focus', diagnostic: null, projection: null }
const result: RefreshResult = { metrics: { cpu: 12.5, memory: { used: 1024, total: 2048 }, disk: { used: 4096, total: 8192 }, processes: [{ pid: 1, command: 'init', cpu: 0.1, memory: 0.2 }], network: [{ name: 'eth0', received: 100, sent: 200, receiveRate: 10, sendRate: 20 }], missing: [] }, diagnostic: null, cleanup: null }

test('shows a diagnostic without a focused workspace', async () => {
  const view = await mount(panel, { host: mockHost({ requests: { 'targets.discover': empty } }) })
  assert.ok(view.find({ text: '当前没有聚焦工作区' }))
  assert.deepEqual(view.errors, [])
  await view.unmount()
})

test('automatically collects the confirmed remote workspace and renders metrics', async () => {
  const view = await mount(panel, { host: mockHost({ requests: { 'targets.discover': found, 'metrics.refresh': result } }) })
  assert.ok(view.find({ text: '12.5%' }))
  assert.ok(view.find({ text: '连接成功 · 已更新' }))
  assert.deepEqual(view.errors, [])
  assert.deepEqual(view.warnings, [])
  await view.unmount()
})

test('clears previous data on workspace change', async () => {
  let current = found
  const view = await mount(panel, { host: mockHost({ requests: { 'targets.discover': () => current, 'metrics.refresh': result } }) })
  assert.ok(view.find({ text: '12.5%' }))
  current = empty
  await view.emit('workspace.changed', { context: null })
  assert.equal(view.find({ text: '12.5%' }), null)
  assert.ok(view.find({ text: '当前没有聚焦工作区' }))
  await view.unmount()
})

test('ignores a delayed collection when the focused workspace changes', async () => {
  let current = found
  let defer = false
  let release: (value: RefreshResult) => void = () => {}
  let started: () => void = () => {}
  const startedRequest = new Promise<void>(resolve => { started = resolve })
  let switched: () => void = () => {}
  const switchedRequest = new Promise<void>(resolve => { switched = resolve })
  const view = await mount(panel, { host: mockHost({ requests: {
    'targets.discover': () => { if (current === empty) switched(); return current },
    'metrics.refresh': () => defer ? new Promise(resolve => { release = resolve; started() }) : result
  } }) })
  defer = true
  const refreshing = view.press({ text: '刷新' })
  await startedRequest
  current = empty
  const changing = view.emit('workspace.changed', { context: null })
  await switchedRequest
  release(result)
  await Promise.all([refreshing, changing])
  assert.equal(view.find({ text: '12.5%' }), null)
  assert.ok(view.find({ text: '当前没有聚焦工作区' }))
  await view.unmount()
})

test('terminal-only workspace events do not repeatedly start collection', async () => {
  let requests = 0
  const context = { workspaceId: 'identity:wt2:ssh%3Aserver:instance', displayName: 'Project', branch: 'main', terminals: [] }
  const view = await mount(panel, { host: mockHost({ requests: { 'targets.discover': found, 'metrics.refresh': () => { requests++; return result } } }) })
  await view.emit('workspace.changed', { context })
  const before = requests
  await view.emit('workspace.changed', { context: { ...context, terminals: [{ id: 'owned', title: 'SSH resource metrics' }] } })
  await view.emit('workspace.changed', { context })
  assert.equal(requests, before)
  await view.unmount()
})

test('Windows folder projection guidance clears after re-detecting a registered SSH workspace', async () => {
  let current: Discovery = {
    ...empty,
    diagnostic: { stage: 'mapping', code: 'focus_folder_not_listed' },
    projection: {
      workspaceCount: 24, remoteWorkspaceCount: 0, projectCount: 12, remoteProjectCount: 0,
      focusType: 'folder', focusMatches: 0, focusWorkspaceHost: 'unlisted', focusProjectLink: 'absent',
      workspacesTruncated: false, projectsTruncated: false
    }
  }
  let collections = 0
  const view = await mount(panel, { host: mockHost({ requests: {
    'targets.discover': () => current,
    'metrics.refresh': () => { collections++; return result }
  } }) })
  assert.ok(view.find({ text: 'Orca 提供了焦点文件夹 ID，但工作区列表中没有这一项' }))
  assert.equal(collections, 0)
  current = found
  await view.press({ text: '重新检测' })
  assert.equal(collections, 1)
  assert.ok(view.find({ text: '12.5%' }))
  assert.deepEqual(view.errors, [])
  await view.unmount()
})
