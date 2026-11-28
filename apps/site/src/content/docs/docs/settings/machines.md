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

The service shares the backend on your LAN at `--hostname` using Visor's own CA (or custom certificates in `credentials/tls/`). On Linux, install `avahi-utils` so `avahi-publish` advertises the `.local` name, or use local DNS or a private reverse proxy. Avoid exposing Visor directly to the public internet or through a public reverse proxy (do so at your own risk); put remote access behind a VPN such as **WireGuard** or **Tailscale**. Behind a reverse proxy, all visitors share the proxy's 10-attempts-per-minute sign-in rate limit, so configure rate limiting on the proxy as well. Use **Add a phone** to pair phones ([Share on this network](/docs/settings/instances/#share-on-this-network)).

Without `--service`, control the backend manually:

```sh
bun run backend:start
bun run backend:status
bun run backend:stop        # drains running work before exiting
```

Closing the browser or desktop app leaves the backend running. Use `backend:stop` to stop it.

## Find logs

Development runs log to the terminal. Background backends (desktop app, `backend:start`, LaunchAgent or systemd) write to `backend.log` in the profile folder; the systemd journal captures only startup output.

Logs rotate past 10 MB, keeping one backup (`backend.log.1`). The default level is `info`. Set `VISOR_LOG_LEVEL` in your shell profile to `debug`, `info`, `warning` or `error`. `debug` adds API request timing and numeric model streaming metrics (wait, thinking, writing durations and chunk update counts), never model output or secrets.

## Change or recover the password

Change your password in Settings, Account with the current password. This signs out every other session, forgets browsers trusted to skip two-factor codes and removes every [MCP client](/docs/using/agent-tools/#let-a-harness-in), while keeping device sign-in.

To recover local access (forgotten password, lost authenticator, broken OIDC provider or passkey lockout):

1. Stop the backend on that machine (`systemctl --user stop visor` for systemd, or `bun run backend:stop`). Stopping drains active work, and recovery requires an idle profile.
2. Run a recovery command from the checkout (or with the `visor` CLI):
   - `bun run auth status`: inspect owner sign-in state without printing secrets.
   - `bun run auth reset-password` (or `bun run owner:reset-password`, the same command): set a new password, sign out every session but this machine's, forget trusted browsers and remove every MCP client.
   - `bun run auth reset-2fa`: remove 2FA, trusted-device tokens and every MCP client.
   - `bun run auth clear-passkeys`: delete registered passkeys.
   - `bun run auth disable-oidc`: disable OIDC sign-in (add `--unlink` to remove the linked subject too).
   - `bun run auth unlock`: clear a 2FA attempt lockout.
   - `bun run auth recover`: one-step interactive emergency unlock (disables 2FA, clears passkeys, disables OIDC and clears lockouts).
3. Start the backend again.

## Where accounts and secrets live

- **GitHub and Jira.** Not stored by Visor. Agents run `gh` and `jira` with your shell environment. On macOS, the desktop app caches that environment in your login keychain ([your shell environment](/docs/settings/desktop/#your-shell-environment)).
- **Models.** Stored by Pi in `~/.pi/agent/auth.json` ([model providers](/docs/connect/models/)).
- **Connectors.** Saved in `state.sqlite` and never sent back to the browser. Covers Discord, Home Assistant, Vaultwarden (API key and master password), Google, [Immich](/docs/connect/immich/) and [Beszel](/docs/connect/beszel/). The Home Assistant voice key is stored only as a hash. Changing a connector's server URL clears the saved secret so Visor never sends credentials to a different host.

Ordinary conversations run unsandboxed like Pi in a terminal. Sandboxed crons can't read Visor's profile or model credentials ([sandbox boundaries](/docs/using/agent-tools/#sandbox)).
