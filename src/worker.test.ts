import { assert, mockHost, mountWorker, test } from 'orca/testing'
import * as main from './worker'

test('reports when no SSH workspace exists', async () => {
  const worker = await mountWorker(main, { host: mockHost({ results: { 'workspace.list': { workspaces: [] } } }) })
  assert.deepEqual(await worker.request('metrics.refresh', {}), { workspace: null, metrics: null, error: 'no-ssh-workspace' })
  await worker.deactivate()
})
