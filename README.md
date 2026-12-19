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

The worker combines `workspace.list`, `workspace.readContext`, and `terminal.list`. SSH workspaces are recognized by an `ssh:` host id, while a focused local workspace also exposes its current terminals as manually selectable candidates. Terminal titles that look like SSH are ordered first, but the panel lets you choose the actual SSH terminal. Remote workspaces use a dedicated terminal, and selected existing terminals receive the same fixed read-only command. The panel reports missing candidates, terminal failures, timeouts, and empty data. No user-provided value is interpolated into the command.

Current release: `0.2.1`. This release discovers SSH terminals from the focused workspace context even when the workspace has no SSH host id.
