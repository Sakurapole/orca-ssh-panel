import { assert, mockHost, mountWorker, test } from 'orca/testing'
import * as main from './worker'

test('reports when no SSH workspace exists', async () => {
  const worker = await mountWorker(main, { host: mockHost({ results: { 'workspace.list': { workspaces: [] }, 'workspace.readContext': null } }) })
  assert.deepEqual(await worker.request('metrics.refresh', {}), { workspace: null, metrics: null, error: 'no-ssh-workspace' })
  await worker.deactivate()
})

test('offers terminals from the focused local workspace', async () => {
  const host = mockHost({
    results: {
      'workspace.list': { workspaces: [{ id: 'local-1', name: 'Project', path: '/project', branch: 'main', hostId: null }] },
      'workspace.readContext': { workspaceId: 'local-1', terminals: [{ id: 'term-1', title: 'bash' }] },
      'terminal.list': { terminals: [{ id: 'term-1', title: 'bash' }] }
    }
  })
  const worker = await mountWorker(main, { host })
  const result = await worker.request('workspaces.list')
  assert.equal(result.focusedId, 'local-1')
  assert.deepEqual(result.workspaces[0], {
    id: 'local-1', name: 'Project', path: '/project', branch: 'main', hostId: null,
    kind: 'ssh-terminal', terminals: [{ id: 'term-1', title: 'bash', sshLikely: false, currentWorkspace: true }]
  })
  await worker.deactivate()
})
