---
title: Vaultwarden and Homepage
description: Give the agent its own password vault, and show Visor's status in a Homepage dashboard.
---

Vaultwarden is under **Bot**, **Connectors** and Homepage is in **Settings**, **Home lab**. Both belong to this instance and never send saved secrets back to the browser. The iPhone app shows only Vaultwarden's status, under **Settings**, **Connectors**.

## Vaultwarden

Gives the agent its own Vaultwarden or Bitwarden account to sign up for and sign in to sites without exposing passwords.

### Before you start

- A dedicated Vaultwarden account for the agent (optionally sharing an organization collection).
- The account's API key from **Account settings**, **Security**, **Keys**, **View API key**.
- Bitwarden CLI on the backend machine (`brew install bitwarden-cli`).

### Connect

1. Open **Bot**, **Connectors**, **Vaultwarden**.
2. Enter **Address** (such as `https://vault.example.com`), **Client ID** (starting with `user.`), **Client secret** and **Master password**.
3. Optionally set a **Shared collection** for newly saved logins, then choose **Connect**.

Visor shows the signed-in account and login count, or **Can't unlock it** if unlocking fails. To remove it, open it again, choose **Disconnect** and confirm.

Visor runs `bw` in an isolated directory separate from your own Bitwarden CLI data and unlocks it for crons and Discord chats too.

### What agents can do

Chats without a project get the `vault` tool, whose `action` picks what it does:

- `logins` lists entry names, usernames and sites, never passwords.
- `fill_login` fills a username, password or one-time code only on the login's matching site over HTTPS or a local address.
- `save_login` generates a password, saves the login and fills the new-password field. The login goes to the shared collection if you set one, otherwise to the agent's own vault.

Visor redacts filled values from all subsequent page reads.

## Homepage

The [Homepage](https://gethomepage.dev) widget displays working runs, Needs you count, open tickets and today's chats.

1. In **Settings**, **Home lab**, **Homepage**, choose **Make a key**. Visor shows the **Widget key** once.
2. Add it to Homepage's environment as `HOMEPAGE_VAR_VISOR_KEY`.
3. Add this widget to Visor's entry in Homepage's `services.yaml` using your Visor URL:

```yaml
widget:
  type: customapi
  url: https://visor.example.com/api/homepage/status
  refreshInterval: 60000
  headers:
    Authorization: Bearer {{HOMEPAGE_VAR_VISOR_KEY}}
  mappings:
    - { field: working, label: Working }
    - { field: needsYou, label: Needs you }
    - { field: tickets, label: Tickets }
    - { field: chatsToday, label: Chats today }
```

Homepage calls the status endpoint server to server, and that endpoint accepts only this key. Use **New key** to rotate it or **Turn off widget** to disable it.
