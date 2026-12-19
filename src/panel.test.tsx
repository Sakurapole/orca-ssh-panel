import { assert, mockHost, mount, test } from 'orca/testing'
import * as panel from './panel'

test('shows an empty SSH workspace state', async () => {
  const view = await mount(panel, { host: mockHost({ requests: { 'workspaces.list': () => ({ workspaces: [], focusedId: null }), 'metrics.refresh': () => ({ workspace: null, metrics: null, error: 'no-ssh-workspace' }) } }) })
  assert.equal(view.find({ role: 'status' })?.text, 'No SSH workspace')
  await view.unmount()
})
