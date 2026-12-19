# Orca SSH resource panel

An official Orca `trusted-worker` plugin that shows read-only CPU, memory, disk, process, and network metrics for SSH workspaces. The panel uses Orca components and communicates with its worker through `plugin.request`.

## Install from Git

Orca installs plugins directly from a Git repository. In Orca, run:

```sh
orca plugin install https://github.com/Sakurapole/orca-ssh-panel.git
```

The first install asks you to review and approve the three declared capabilities. Validate a checkout with `orca plugin validate . --json`.

## Development

This plugin has no build step. Orca transpiles `src/panel.tsx` and `src/worker.ts` when loading the panel. Generate local typings if needed with `orca plugin types .`, then run:

```sh
orca plugin validate . --json
orca plugin test . --json
orca plugin check . --json
```

The worker lists workspaces through `workspace.list`, identifies SSH hosts by their `ssh:` host id, opens a background terminal with a fixed read-only command, and parses its output. It reports no SSH workspace, terminal failures, timeouts, and empty data in the panel. No user-provided value is interpolated into the command.
