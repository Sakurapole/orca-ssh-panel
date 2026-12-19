# Orca plugin metadata

`orca-plugin.json` follows manifest version 2. It declares a `trusted-worker` execution profile, `src/worker.ts` as `main`, and a components sidebar panel in `src/panel.tsx` with the `gauge` right-sidebar icon. The worker requests only `workspace:read`, `terminal:send`, and `terminal:read`.

## Install

Install the repository with Orca's official Git installer:

```sh
orca plugin install https://github.com/Sakurapole/orca-ssh-panel.git
```

For a local checkout, use `orca plugin validate . --json`, `orca plugin test . --json`, and `orca plugin check . --json`. Publishing and repository release are handled separately.

## Runtime behavior

The worker calls `workspace.list` and `workspace.readContext`, then selects SSH workspaces whose `hostId` begins with `ssh:`. A refresh calls `terminal.create` with a fixed shell command made only of read-only system commands, reads output using `terminal.read`, and closes the terminal it opened. The panel receives results with `plugin.request` and shows connection status, errors, and empty-data states.
