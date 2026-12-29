---
title: Machines and services
description: Run Visor as an always-on service, find its logs, recover a forgotten password and see where accounts and secrets live.
---

This page covers running Visor from a checkout, such as on a home server. The desktop app manages its own backend ([desktop app](/docs/settings/desktop/)). For profile paths, see [where data lives](/docs/install/data/).

## Run as a service

```sh
bun run setup --service --hostname visor-server.local
journalctl --user -u visor     # the service's start output on Linux
```

On Linux, this installs a systemd user service with lingering so it runs without an active login. On macOS, it installs a LaunchAgent.

The service pins the full path of the `bun` binary that ran setup (such as `~/.bun/bin/bun`). `bun upgrade` updates that binary in place; if you move Bun, run setup again.

The service shares the backend on your LAN at `--hostname`, or without it the network name in Settings, Instances, using Visor's own CA (or custom certificates in `credentials/tls/`). The service sets a `--hostname` name again each time it starts, so to rename the machine in Settings later, run `bun run setup --service` again without `--hostname`. On Linux, install `avahi-utils` so `avahi-publish` advertises the `.local` name, or use local DNS or a private reverse proxy. Avoid exposing Visor directly to the public internet or through a public reverse proxy (do so at your own risk); put remote access behind a VPN such as **WireGuard** or **Tailscale**. Behind a reverse proxy, all visitors share the proxy's 10-attempts-per-minute sign-in rate limit, so configure rate limiting on the proxy as well. Use **Add a phone** to pair phones ([Share on this network](/docs/settings/instances/#share-on-this-network)).

Without `--service`, control the backend manually:

```sh
bun run backend:start
bun run backend:status
bun run backend:stop        # drains running work before exiting
```

Closing the browser or desktop app leaves the backend running. Use `backend:stop` to stop it.

## Find logs

Development runs log to the terminal. Background backends (desktop app, `backend:start`, LaunchAgent or systemd) write to `backend.log` in the profile directory; the systemd journal captures only startup output.

Logs rotate past 10 MB, keeping one backup (`backend.log.1`). The default level is `info`. Set `VISOR_LOG_LEVEL` in your shell profile to `debug`, `info`, `warning` or `error`. `debug` adds API request timing and numeric model streaming metrics (wait, thinking, writing durations and chunk update counts), never model output or secrets.

## Change or recover the password

Change your password in Settings, Account (Settings, Authentication in the Mac app) with the current password. This signs out every other session, forgets browsers trusted to skip two-factor codes and removes every [MCP client](/docs/using/agent-tools/#let-another-agent-in), while keeping device sign-in. Other phones and browsers get no notifications until they sign in again.

To recover access after a forgotten password, a lost authenticator, a broken single sign-on provider or a passkey lockout, work on the machine Visor runs on:

1. Stop the backend. In the Mac app, choose **Stop Backend** from the Visor menu. In the Linux app, choose **Stop Visor's backend** in Settings, Background. The app stays signed in on its own machine, so this needs no password. For a systemd service, run `systemctl --user stop visor`. From a checkout, run `bun run backend:stop`. Recovery needs the backend stopped, and stopping it lets running work finish first.
2. Run a recovery command with `visor auth`. If `visor` isn't on your PATH, run the copy the app carries: `/Applications/Visor.app/Contents/Resources/app/bin/visor` on a Mac, or `/opt/visor-desktop/Resources/app/bin/visor` from the Linux package. From a checkout, `bun run auth` takes the same commands.
   - `visor auth status`: show the owner's sign-in state without printing secrets.
   - `visor auth reset-password`: set a new password, sign out every session but this machine's, forget trusted browsers and devices that get notifications, and remove every MCP client.
   - `visor auth reset-2fa`: remove 2FA, sign out every session but this machine's, forget trusted browsers and devices that get notifications, and remove every MCP client.
   - `visor auth clear-passkeys`: delete registered passkeys.
   - `visor auth disable-oidc`: turn off single sign-on. Add `--unlink` to remove the linked identity too.
   - `visor auth unlock`: clear a 2FA attempt lockout.
   - `visor auth recover`: an interactive emergency unlock that turns off 2FA, clears passkeys, turns off single sign-on and clears lockouts. Like `reset-2fa`, it also signs out every session but this machine's, forgets trusted browsers and devices that get notifications, and removes every MCP client.
3. Start Visor again: choose **Start Backend** from the Mac app's Visor menu, open the Linux app, run `systemctl --user start visor`, or run `bun run backend:start`.

## Where accounts and secrets live

- **GitHub.** Not stored by Visor. Agents run `gh` with your shell environment. The web-based Mac app caches that environment in your login keychain ([your shell environment](/docs/settings/desktop/#your-shell-environment)).
- **Models.** Stored by Pi in `~/.pi/agent/auth.json` ([model providers](/docs/connect/models/)).
- **Connectors.** Saved in `state.sqlite` and never sent back to the browser. Covers [Jira](/docs/connect/jira/#connect), Discord, Home Assistant, Vaultwarden (API key and master password), Google, [Immich](/docs/connect/immich/) and [Beszel](/docs/connect/beszel/). The Home Assistant voice key is stored only as a hash. Changing a connector's server URL clears the saved secret so Visor never sends credentials to a different host.

Ordinary conversations run unsandboxed like Pi in a terminal. Chats, tickets and crons that run in a [VM](/docs/using/vms/) can't read Visor's profile or model credentials.
