# Orca SSH resource panel

This repository does not contain an installed Orca plugin SDK or a documented right-sidebar extension API. A search of the local Orca resources and publicly accessible repositories found no official contract to implement. The project therefore ships a self-contained adapter package with an explicitly non-official `orca-plugin.json` manifest. Orca hosts can load `static/index.html` in a right-side webview and proxy `/api/*` to `server.py` through the contract in [PLUGIN.md](PLUGIN.md).

## Run

Requires Python 3.10+ and the OpenSSH `ssh` client. Connections always use `BatchMode=yes`, so this panel never opens an interactive password or passphrase prompt. Authentication must already be available through the user's SSH agent or OpenSSH configuration (including an `IdentityFile` configured there). The application does not accept, read, log, or store passwords or private keys.

```sh
python3 server.py --bind 127.0.0.1 --port 8765
# open http://127.0.0.1:8765/
```

Enter a host and optional user/port, then select **Connect / refresh**. The target is passed as a separate argument to `ssh`; shell input is never interpolated into a command. Each refresh has a 10-second timeout. The panel reports disconnected, timeout, permission, and empty-data states.

## Boundary

`GET /api/status` returns `{connected, target, error, metrics}`. `POST /api/connection` accepts `{host, user?, port?}` and immediately validates the profile. `GET /api/refresh` executes fixed read-only commands over SSH. The server binds to loopback by default. This is a standalone implementation and does not claim to call an Orca API.

## Build and install the adapter bundle

```sh
python3 packaging/build_plugin.py
```

This creates `dist/orca-ssh-resource-panel-0.1.0.zip`, containing the
manifest, service, webview, and installation contract. Extract it and let an
Orca host adapter run the manifest's service command from the extracted
directory. The manifest's `sidebar.location` is a hint for hosts with a
right-sidebar webview entry. There is no native Orca registration until Orca
publishes an extension API, so hosts must provide this small adapter boundary.

## Tests

```sh
python3 -m unittest discover -s tests -v
```
