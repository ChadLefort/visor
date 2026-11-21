---
title: Machines and services
description: Run Visor as an always-on service, find its logs, recover a forgotten password and see where accounts and secrets live.
---

These are for running Visor from a checkout, such as on a home server. The desktop app handles its own backend. See [desktop app](/docs/settings/desktop/). For the profile folder and its files, see [where data lives](/docs/install/data/).

## Run as a service

```sh
bun run setup --service --hostname visor-server.local
journalctl --user -u visor     # the service's start output on Linux
```

On Linux, this creates a systemd user service with lingering, so it runs without a login. On macOS, it creates a LaunchAgent.

The service runs the Bun that ran setup, by its full path, like `~/.bun/bin/bun`. `bun upgrade` replaces that file, so the service picks up an upgrade on its next start. If Bun moves, run setup again.

The service starts the backend and shares it on your network at `--hostname`, like `visor-server.local`, with a certificate from Visor's own authority. Certificate files in the profile's `credentials/tls` folder win, as they do for the desktop app. Behind a reverse proxy, every visitor reaches Visor from the proxy's address, so they share its limit of ten sign-in attempts a minute. Limit attempts at the proxy too, or one stranger's wrong guesses can keep you waiting. To set up a phone, use **Add a phone**. See [Share on this network](/docs/settings/instances/#share-on-this-network).

On Linux, Visor advertises the name with Avahi when `avahi-publish` is installed, from the `avahi-utils` package. Without it, give the machine a DNS name or put it behind a proxy.

Without `--service`, start and stop the backend yourself:

```sh
bun run backend:start
bun run backend:status
bun run backend:stop        # drains running work before exiting
```

Closing the browser or desktop app doesn't stop backend work. Use `backend:stop` when you need it to stop.

## Find logs

Development logs go to the terminal. A backend running in the background writes to `backend.log` in the profile folder, whether the desktop app, `backend:start`, a login agent or `setup --service` started it. The service journal holds only the start command's output.

After the log passes 10 MB, Visor keeps one older copy as `backend.log.1`. The default level is `info`. Set `VISOR_LOG_LEVEL` in your shell profile to `debug`, `info`, `warning` or `error`. Debug logging includes each API request's method, path, status and time. For each model response, it logs how long the response waited for the model, how long the model thought and how long it took to write its text. It also logs how that text reached each open conversation: how many times it grew, the largest step and how many updates carried it. These are numbers only, never what the model wrote.

## Change or recover the password

Change an instance's password in Settings, Account with the current password. This signs out other password sessions but keeps device sign-in.

If you forget the password:

1. Stop that instance's backend on its machine. Stopping drains running work.
2. From its checkout, run `bun run owner:reset-password`.
3. Enter the new password twice. The command doesn't echo it, and it signs out password sessions.
4. Start the backend again.

For a systemd service, stop it with `systemctl --user stop visor` first and start it afterward. The reset needs a profile that isn't in use.

## Where accounts and secrets live

Visor stores no Jira or GitHub credentials. Agents run `jira` and `gh` with your normal shell environment and use those CLIs' own accounts. On macOS the desktop app keeps a copy of that environment, tokens included, in your login keychain so the backend starts without waiting for your shell. See [your shell environment](/docs/settings/desktop/#your-shell-environment). Model sign-ins are stored by Pi, in `auth.json` in Pi's agent folder, `~/.pi/agent` by default. See [model providers](/docs/connect/models/).

Connector secrets saved under Bot, Connectors live in `state.sqlite` and never go back to the browser. These include the Discord bot token, Home Assistant access token, Vaultwarden API key and master password, Google login, [Immich](/docs/connect/immich/) API key and [Beszel](/docs/connect/beszel/) API token. The Home Assistant voice key is stored only as a hash.

Changing a connector's server address needs its secret again. Visor never sends a saved secret to a different server.

Ordinary conversations run unsandboxed, like Pi in the terminal. A sandboxed cron can't see Visor's profile or the model sign-in files. See [sandbox boundaries](/docs/using/agent-tools/#sandbox).
