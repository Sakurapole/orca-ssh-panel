# Orca plugin metadata

`orca-plugin.json` follows manifest version 2. It declares a `trusted-worker` execution profile, `src/worker.ts` as `main`, and a components sidebar panel in `src/panel.tsx` with the `gauge` right-sidebar icon. The worker requests only `workspace:read`, `terminal:send`, and `terminal:read`.

## Install

Install the repository with Orca's official Git installer:

```sh
orca plugin install https://github.com/Sakurapole/orca-ssh-panel.git
```

For a local checkout, use `orca plugin validate . --json`, `orca plugin test . --json`, and `orca plugin check . --json`. Publishing and repository release are handled separately.

## Runtime behavior

The worker calls `workspace.list`, `workspace.readContext`, and `terminal.list`. Remote workspaces whose `hostId` begins with `ssh:` use a dedicated terminal. When the focused workspace is local, its context terminals are offered as candidates even when their titles do not mention SSH, with SSH-like titles ordered first and an explicit manual terminal selector. A refresh sends a fixed read-only command to the selected existing terminal or creates a dedicated one for a remote workspace, reads output with `terminal.read`, and closes only terminals it created. The panel receives results with `plugin.request` and shows connection status, candidate selection, errors, and empty-data states.

The current manifest version is `0.2.1`.
