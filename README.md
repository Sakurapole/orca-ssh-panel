# Orca SSH resource panel

This repository does not contain an installed Orca plugin SDK or a documented right-sidebar extension API. The project therefore provides a standalone, embeddable panel with a small HTTP boundary. Orca can host `static/index.html` in a right-side webview and proxy `/api/*` to `server.py`; when an official extension API is available, only this boundary needs adapting.

## Run

Requires Python 3.10+ and the OpenSSH `ssh` client. Connections always use `BatchMode=yes`, so this panel never opens an interactive password or passphrase prompt. Authentication must already be available through the user's SSH agent or OpenSSH configuration (including an `IdentityFile` configured there). The application does not accept, read, log, or store passwords or private keys.

```sh
python3 server.py --bind 127.0.0.1 --port 8765
# open http://127.0.0.1:8765/
```

Enter a host and optional user/port, then select **Connect / refresh**. The target is passed as a separate argument to `ssh`; shell input is never interpolated into a command. Each refresh has a 10-second timeout. The panel reports disconnected, timeout, permission, and empty-data states.

## Boundary

`GET /api/status` returns `{connected, target, error, metrics}`. `POST /api/connection` accepts `{host, user?, port?}` and immediately validates the profile. `GET /api/refresh` executes fixed read-only commands over SSH. The server binds to loopback by default. This is a standalone implementation and does not claim to call an Orca API.

## Tests

```sh
python3 -m unittest discover -s tests -v
```
