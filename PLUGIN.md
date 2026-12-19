# Orca adapter package

`orca-plugin.json` is a small, versioned adapter manifest for this panel. No
official Orca plugin SDK, manifest schema, or right-sidebar extension API was
available in the local Orca installation or in the public repositories checked
while preparing this package. The manifest is deliberately named
`orca-adapter`, and is not presented as an official Orca format.

## Host contract

An Orca host adapter should read the manifest, start the service command with
the package directory as its working directory, and expose the webview entry
at `http://127.0.0.1:8765/`. The webview only calls `/api/status`,
`/api/connection`, and `/api/refresh`. A host that assigns a different local
port must replace the `--port` argument and proxy these paths to that port.

The right-sidebar location and title are hints for hosts that support sidebar
panels. Hosts without a webview/sidebar API can run the same command and open
the URL in a browser. This package does not claim native Orca registration.

## Installing from the bundle

Build `dist/orca-ssh-resource-panel-0.1.0.zip` with:

```sh
python3 packaging/build_plugin.py
```

Extract the zip into a plugin directory, then have the host adapter launch the
manifest's service command. The service binds to loopback, uses OpenSSH
`BatchMode=yes`, and requires credentials already available through the SSH
agent or OpenSSH configuration. It never accepts or stores private keys or
passwords.

When an official Orca extension API becomes available, only the host adapter
and manifest translation need to change. The HTTP service and webview remain
the integration boundary.
