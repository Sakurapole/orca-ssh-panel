import { defineCheck } from 'orca/testing'

export default defineCheck({
  empty: { requests: { 'workspaces.list': () => ({ workspaces: [], focusedId: null }), 'metrics.refresh': () => ({ workspace: null, metrics: null, error: 'no-ssh-workspace' }) } }
})
