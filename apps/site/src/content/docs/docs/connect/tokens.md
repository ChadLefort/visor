---
title: Tokens and keys
description: What each integration asks for, where you get it, and where it goes in Visor.
---

Most integrations need a token, key or sign-in from the connected service. Use this table as a quick lookup; each integration's page has the full setup steps.

## Where to get each one

| Integration                                                            | Visor asks for                    | Where to get it                                                                                                                                                                                                                                            | Where it goes                                                                          |
| ---------------------------------------------------------------------- | --------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------- |
| [Models](/docs/connect/models/#sign-in)                                | Sign-in or provider API key       | Sign in via OAuth through Visor for Anthropic, OpenAI, Codex, GitHub Copilot, Antigravity (OAuth only, no API keys), xAI or OpenRouter; sign in to Claude Code with `claude auth login`; create API keys for Fireworks, Vercel AI Gateway and OpenCode Go. | Setup **Models** step, or Settings, Providers                                          |
| [GitHub](/docs/connect/github/#install-and-sign-in)                    | `gh` CLI sign-in                  | Run `gh auth login --web` on the backend machine.                                                                                                                                                                                                          | Nothing to paste (Visor uses `gh`)                                                     |
| [Jira](/docs/connect/jira/#install-and-sign-in-to-the-cli)             | `jira` CLI sign-in and API token  | Create a token at [id.atlassian.com, API tokens](https://id.atlassian.com/manage-profile/security/api-tokens), then run `jira init`.                                                                                                                       | CLI config and `JIRA_API_TOKEN` in your shell                                          |
| [Google](/docs/connect/google/#connect)                                | Agent's `gws` login               | Run `gws auth login -s gmail,calendar,drive` as the agent, then `gws auth export --unmasked`.                                                                                                                                                              | Bot, Connectors, Google, **Login**                                                     |
| [Home Assistant](/docs/connect/home-assistant/#before-you-start)       | Long-lived access token           | In Home Assistant, open your profile, **Security** tab, **Create token** under Long-lived access tokens.                                                                                                                                                   | Bot, Connectors, Home Assistant, **Access token**                                      |
| [Immich](/docs/connect/immich/#before-you-start)                       | API key with four permissions     | In Immich, open **Account settings**, **API keys**, **New API key** (`album.read`, `asset.read`, `asset.view`, `face.read`).                                                                                                                               | Bot, Connectors, Immich, **API key**                                                   |
| [Beszel](/docs/connect/beszel/#before-you-start)                       | Read-only user API token          | In PocketBase admin at `/_/`, open **users**, select the read-only user, open its `...` menu, and choose **Impersonate** with a long duration.                                                                                                             | Bot, Connectors, Beszel, **API token**                                                 |
| [Discord](/docs/connect/discord/#make-a-bot)                           | Bot token                         | In the [Discord developer portal](https://discord.com/developers/applications), open your app, **Bot** tab, **Reset Token**.                                                                                                                               | Bot, Connectors, Discord, **Bot token**                                                |
| [Vaultwarden](/docs/connect/more-connectors/#vaultwarden)              | Agent API key and master password | In the agent's vault, open **Account settings**, **Security**, **Keys**, **View API key**.                                                                                                                                                                 | Bot, Connectors, Vaultwarden, **Client ID**, **Client secret** and **Master password** |
| [Homepage](/docs/connect/more-connectors/#homepage)                    | Visor-generated key               | Bot, Connectors, Homepage, **Make a key**.                                                                                                                                                                                                                 | Homepage environment as `HOMEPAGE_VAR_VISOR_KEY`                                       |
| [Browser extension](/docs/connect/browser-extension/#connect-to-visor) | One-time connection code          | Settings, Browser extension, **Generate connection code** (**New connection code** in the Mac app).                                                                                                                                                        | Extension popup                                                                        |
| [Wall frame](/docs/frame/overview/#pair-a-frame)                       | One-time setup code               | Settings, Frame, **Pair a frame**, with **Share on this network** on in Settings, Instances.                                                                                                                                                               | Frame via `adb` setup command                                                          |

Of the connectors, the iPhone app can set up only Home Assistant and Beszel, in Settings, **Connectors**, and its button is **Save**. Set up the others in the Mac or web app.

## Give each one only what it needs

- Create dedicated accounts where supported (a read-only Beszel user, and separate Google and Vaultwarden accounts for the agent).
- Grant only the permissions listed on each integration's page.
- Copy tokens immediately, because Home Assistant, Immich, Discord and Beszel show them once.

## How Visor keeps them

Visor stores tokens and keys in its backend database and never sends them to a browser, phone or wall frame. Connector cards show only whether a secret is saved. Saved tokens bind to their saved address, so changing a connector's address requires re-entering the token.

## Replace or remove one

To rotate a token, paste the new one and choose **Save changes**.

To remove a connector:

- **Google, Immich, Beszel or Vaultwarden.** Choose **Disconnect**, then **Save changes**.
- **Home Assistant or Discord.** In the Mac app, choose **Disconnect**. In the web app, choose **Remove** beside the token field. Then choose **Save changes**.
- **Homepage.** Choose **Turn off widget**. It applies immediately.

Visor forgets the token and the address, except Home Assistant's address, which stays saved. Nothing changes in the remote service.

To invalidate a token everywhere, revoke it in the issuing service (delete the Home Assistant token or Immich key, reset the Discord bot token, or change the Beszel user's password).

## Tokens from your shell

Some tokens come from your shell environment instead of Visor's database, such as `JIRA_API_TOKEN` for [Jira](/docs/connect/jira/) or provider keys like `ANTHROPIC_API_KEY`.

The backend reads your shell environment once at startup and stays running when you close the window. After changing environment variables or `PATH`, choose **Restart Backend** from the Visor menu on a Mac. On Linux, choose **Stop Visor's backend** in Settings, Background and reopen Visor. See [your shell environment](/docs/settings/desktop/#your-shell-environment).
