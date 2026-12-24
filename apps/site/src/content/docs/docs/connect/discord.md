---
title: Discord
description: Talk to Visor from Discord with your own bot, and let crons post their replies there.
---

Connect a Discord bot under **Bot**, **Connectors**, **Discord** to chat with Visor from Discord and receive cron posts. DMs start chats, server mentions open threads, and both sync with Visor so you can continue in either place. Visor answers only the Discord account that owns the bot's application, or the team's owner for a team's bot. Anyone else who mentions or DMs it hears "Visor only responds to the Discord account it's connected to." at most once an hour. Anything it posts in a channel can be read by anyone who can see that channel, so give it a private server of your own or use DMs.

Run the bot on one Visor instance only. Two instances sharing a bot answer every message twice.

## Make a bot

1. In the [Discord developer portal](https://discord.com/developers/applications), choose **New Application** and name it.
2. On the **Bot** tab, choose **Reset Token**, copy the token, and turn on **Message Content Intent**.
3. For server use, open **OAuth2**, **URL Generator**, select `bot`, and grant permissions to read and send messages, create public threads, send messages in threads, attach files and add reactions. Open the generated URL to invite the bot.

Turn on **Developer Mode** under Discord's User Settings, Advanced so you can right-click any channel for **Copy Channel ID**.

## Connect

1. Open **Bot**, **Connectors**, **Discord** in Visor.
2. Paste the token into **Bot token**.
3. Optionally add a channel or DM ID in **Home channel (optional)** for cron replies.
4. Choose **Save changes** to connect immediately.

The iPhone app shows Discord's status under **Settings**, **Connectors** but can't set it up.

## Use it

- A DM starts a chat and continues it until you send `/new`.
- Mention the bot in a server channel to open a thread, then talk in the thread without mentions.
- Visor reacts with eyes while working and a check mark when done. Questions with options render as buttons, and replies never ping.
- Replies delivered in Discord stay out of [Needs you](/docs/using/sidebar-and-needs-you/#read-finished-answers) and do not notify you. Failed posts show a warning in Needs you instead. Cron posts still appear in Needs you.
- With [voice](/docs/connect/voice/) set up, Visor transcribes your voice messages and answers them with text and a spoken reply.
- Crons set to post to Discord reply in a thread in the home channel, or directly if the home channel is a DM. Crons set to DM message you.

## Disconnect

In the Mac app, choose **Disconnect** on the Discord card, then **Save changes**. In the web app, choose **Remove** beside the bot token, then **Save changes**.

## When it fails

| Problem                | What to do                                                                                   |
| ---------------------- | -------------------------------------------------------------------------------------------- |
| Rejected token         | Visor stops retrying until you save a new token. Reset it in Discord and paste it again.     |
| Invalid token or IDs   | Check you pasted the full token and a numeric 17 to 20 digit channel ID, not a channel name. |
| Answers nobody         | Discord didn't say who owns the bot. Check the application's owner in the developer portal.  |
| Cannot post in channel | Grant the bot permission to send messages and create threads in that channel.                |
| Cannot open thread     | Use a server text channel or a DM as the home channel.                                       |

Visor retries other connection errors automatically with backoff up to five minutes.
