---
title: Vaultwarden and Homepage
description: Give the agent its own password vault, and show Visor's status in a Homepage dashboard.
---

Two more connectors live under **Bot**, **Connectors**. Each instance keeps its own, and saved secrets never come back to the browser.

## Vaultwarden

Gives the agent its own Vaultwarden or Bitwarden account, so it can sign up for and sign in to sites without seeing passwords.

### Before you start

- A separate account for the agent on your Vaultwarden server. Optionally, share an organization collection with it.
- The account's API key, from **Account settings**, **Security**, **Keys**, **View API key**.
- The Bitwarden CLI on the machine running Visor's backend: `brew install bitwarden-cli`.

### Connect

1. In Bot, Connectors, Vaultwarden, fill in **Address** (like `https://vault.example.com`), **Client ID** (it starts with `user.`), **Client secret** and **Master password**.
2. Optionally name a **Shared collection** where the agent saves new logins.
3. Choose **Save changes**.

The card then says "Signed in as" the account, with how many logins it holds. If it can't unlock the vault, it says **Can't unlock it**. **Disconnect**, then **Save changes**, removes it.

Visor runs `bw` in its own folder, separate from your own Bitwarden CLI data, and unlocks it for crons and Discord chats too.

### What agents can do

Chats without a project get three tools. `vault_logins` lists names, usernames and sites, never passwords. `screen_fill_login` fills a username, password or one-time code only on the login's own site, over HTTPS or a local address. `vault_save_login` signs up with a generated password, saves it to the shared collection and fills it in. Visor leaves filled values out of every later page read.

## Homepage

The [Homepage](https://gethomepage.dev) widget shows what's working, what needs you, open tickets and today's chats.

1. In Bot, Connectors, Homepage, choose **Make a key**. Visor shows the **Widget key** once.
2. Put it in Homepage's environment as `HOMEPAGE_VAR_VISOR_KEY`.
3. Add this widget to Visor's entry in Homepage's `services.yaml`, with your Visor address:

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

Homepage calls Visor server to server, so the key never reaches a browser. The status address accepts only this key. **New key** replaces it, and **Turn off widget** removes it.
