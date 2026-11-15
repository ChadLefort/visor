---
title: Tokens and keys
description: What each integration asks for, where you get it, and where it goes in Visor.
---

Most integrations need a token, key or sign-in from the other service. This page says where each one comes from. Each integration's own page has the full steps.

## Where to get each one

| Integration                                                            | Visor asks for                                  | Where you get it                                                                                                                                                   | Where it goes                                                                 |
| ---------------------------------------------------------------------- | ----------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------- |
| [Models](/docs/connect/models/#sign-in)                                | A sign-in, or a provider's API key              | Sign in from Visor for Anthropic, OpenAI or GitHub Copilot. Make an API key in the provider's own console for the rest.                                            | Setup's **Models** step; Settings, Account, **Run setup again** returns to it |
| [GitHub](/docs/connect/github/#install-and-sign-in)                    | The `gh` CLI's sign-in                          | Run `gh auth login --web` on the machine running Visor's backend.                                                                                                  | Nothing to paste; Visor uses the CLI                                          |
| [Jira](/docs/connect/jira/#install-and-sign-in-to-the-cli)             | The `jira` CLI's sign-in, with an API token     | Make a token at [id.atlassian.com, API tokens](https://id.atlassian.com/manage-profile/security/api-tokens), then run `jira init`.                                 | Nothing to paste; Visor uses the CLI                                          |
| [Google](/docs/connect/google/#connect)                                | The agent's `gws` login                         | Run `gws auth login -s gmail,calendar,drive` as the agent's account, then `gws auth export --unmasked`.                                                            | Bot, Connectors, Google, **Login**                                            |
| [Home Assistant](/docs/connect/home-assistant/#before-you-start)       | A long-lived access token                       | Home Assistant: your profile, **Security** tab, **Create token** under Long-lived access tokens.                                                                   | Bot, Connectors, Home Assistant, **Access token**                             |
| [Immich](/docs/connect/immich/#before-you-start)                       | An API key with four permissions                | Immich: **Account settings**, **API keys**, **New API key**, with `album.read`, `asset.read`, `asset.view` and `face.read`.                                        | Bot, Connectors, Immich, **API key**                                          |
| [Beszel](/docs/connect/beszel/#before-you-start)                       | An API token for a read-only user               | The hub's PocketBase admin at `/_/`: **users**, the read-only user, its **⋯** menu, **Impersonate**, with a long duration.                                         | Bot, Connectors, Beszel, **API token**                                        |
| [Discord](/docs/connect/discord/#make-a-bot)                           | A bot token, and the user IDs it answers        | The [Discord developer portal](https://discord.com/developers/applications): your application, **Bot** tab, **Reset Token**. Copy user IDs with Developer Mode on. | Bot, Connectors, Discord, **Bot token** and **Allowed users**                 |
| [Vaultwarden](/docs/connect/more-connectors/#vaultwarden)              | The agent account's API key and master password | The agent's vault: **Account settings**, **Security**, **Keys**, **View API key**.                                                                                 | Bot, Connectors, Vaultwarden, **Client ID** and **Client secret**             |
| [Homepage](/docs/connect/more-connectors/#homepage)                    | Nothing; Visor makes the key                    | Bot, Connectors, Homepage, **Make a key**.                                                                                                                         | Homepage's environment, as `HOMEPAGE_VAR_VISOR_KEY`                           |
| [Browser extension](/docs/connect/browser-extension/#connect-to-visor) | A one-time connection code                      | Visor makes it in Settings, Browser extension, **Generate connection code**.                                                                                       | The extension's popup                                                         |
| [Wall frame](/docs/frame/overview/#pair-a-frame)                       | A setup code                                    | Visor makes it in Settings, Frame, **Pair a frame**.                                                                                                               | The frame, through the setup command                                          |

## Give each one only what it needs

- Make a separate account for Visor where the service has accounts: a read-only Beszel user, the agent's own Google and Vaultwarden accounts.
- Give a key only the permissions its page lists, like Immich's four.
- Copy a token as soon as the service shows it. Home Assistant, Immich, Discord and Beszel show it once.

## How Visor keeps them

Visor keeps every token and key in its own database on the machine running its backend. A connector's card says whether one is saved, never what it is. No token or key ever reaches a browser, a phone or the wall frame.

A saved token goes only to the address it was saved with. If you change a connector's address, Visor asks for the token again.

## Replace or remove one

To replace a token, paste the new one where the old one went and choose **Save changes**. To remove a connector, choose **Disconnect**, then **Save changes**. Visor forgets its address and token, and the other service doesn't change.

To cut off a token everywhere, revoke it in the service that made it: delete the Home Assistant token or Immich key, reset the Discord bot's token, or change the Beszel user's password.

## Tokens from your shell

Some tokens never go in Visor's database. Visor reads them from your shell's environment, like `JIRA_API_TOKEN` for [Jira](/docs/connect/jira/) or a model provider's key such as `ANTHROPIC_API_KEY`.

The backend reads your shell once, when it starts, the way a terminal does when it opens. It keeps running after you quit the window, so crons, Discord and your other devices can still reach it. So after you add or change one of these, restart the backend. Choose **Restart Backend** from the Visor menu, or choose **Stop Visor's backend** in Settings, Background and open Visor again. Quitting and reopening Visor isn't enough. The same goes for anything else your shell sets, like `PATH`. See [your shell environment](/docs/settings/desktop/#your-shell-environment).
