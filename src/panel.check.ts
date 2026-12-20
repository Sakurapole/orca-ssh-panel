import { defineCheck } from 'orca/testing'

export default defineCheck({
  empty: { results: {
    'workspace.readContext': null,
    'workspace.list': { workspaces: [], truncated: false },
    'project.list': { projects: [], truncated: false }
  } },
  windowsMissingFolder: { results: {
    'workspace.readContext': { workspaceId: 'folder:absent', displayName: 'SSH folder', branch: '', terminals: [] },
    'workspace.list': { workspaces: [{ id: 'folder:local', kind: 'folder', name: 'Local', path: 'C:/Projects', branch: null, hostId: null }], truncated: false },
    'project.list': { projects: [], truncated: false }
  } },
  remote: { results: {
    'workspace.readContext': { workspaceId: 'identity:wt2:ssh%3Aserver:instance', displayName: 'Server', branch: 'main', terminals: [] },
    'workspace.list': { workspaces: [{ id: 'identity:wt2:ssh%3Aserver:instance', name: 'Server', kind: 'worktree', hostId: null, projectId: 'repo', path: '/project', branch: 'main' }], truncated: false },
    'project.list': { projects: [{ id: 'repo', name: 'Project', kind: 'git', hostId: 'ssh:server', path: '/project' }], truncated: false },
    'terminal.create': { terminalId: 'owned' },
    'terminal.read': { lines: ['ORCA_RESOURCE_BEGIN_V2', '@C|12.5;', '@M|1024|2048;', '@D|4096|8192;', '@P|1|init|0.1|0.2;', '@N|eth0|100|200|10|20;', 'ORCA_RESOURCE_END_V2'], truncated: false },
    'terminal.close': { closed: true }
  } }
})
