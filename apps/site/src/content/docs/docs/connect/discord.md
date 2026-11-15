---
title: Discord
description: Talk to Visor from Discord with your own bot, and let crons post their replies there.
---

With Discord connected, you can message Visor from Discord on any device. A DM starts a chat. In a server channel, mentioning the bot opens a thread. These chats appear in Visor too, and you can continue them in either place.

Configure it under **Bot**, **Connectors**, **Discord**. Run the bot on one Visor instance only. Two instances with the same bot answer every message twice.

## Make a bot

1. In the [Discord developer portal](https://discord.com/developers/applications), choose **New Application** and name it.
2. On the **Bot** tab, choose **Reset Token** and copy the token.
3. On the same tab, turn on **Message Content Intent**.
4. To use it in a server, open **OAuth2**, **URL Generator**, tick `bot`, then the permissions to read and send messages, create public threads and send messages in threads, attach files and add reactions. Open the URL it makes and add the bot to your server.

In Discord, turn on Developer Mode under User Settings, Advanced, so you can copy IDs. Right-click your name and choose **Copy User ID**. For a home channel, right-click the channel and choose **Copy Channel ID**.

## Connect

1. In Visor, open Bot, Connectors, Discord.
2. Paste the token into **Bot token**.
3. In **Allowed users**, enter your Discord user ID, and anyone else's, separated by commas. Only these people reach Visor, up to 20. Everyone you list gets an ordinary, unsandboxed chat. That's an agent with a shell on this machine, running as you, with your connected accounts. List only people you'd hand your keyboard to. Whoever takes over one of their Discord accounts gets the same.
4. Optionally, put a channel or DM ID in **Home channel (optional)**. Crons post their replies there.
5. Choose **Save changes**. The bot connects at once.

The card then says "Connected as" the bot, with how many users are allowed and whether crons have a home channel. The Bot page's header shows **On Discord as** the bot.

## Use it

- A DM starts a chat. Later DMs continue it until you send `/new`.
- In a server channel, mention the bot to open a thread, then keep talking in the thread without mentions.
- Visor reacts with eyes while it works and a check mark when it replies. Questions with options show buttons. Replies never ping anyone.
- A reply to your message that reaches you in Discord stays out of [Needs you](/docs/using/sidebar-and-needs-you/#read-finished-answers) and sends no notification. If Discord couldn't post a reply, Visor marks it with a warning, shows it in Needs you and notifies you instead. A cron's post still shows in Needs you.
- A voice message gets a transcribed reply and, with [voice](/docs/connect/voice/) set up, a spoken one.
- A cron set to post to Discord replies in a thread in the home channel, or straight into it when the home channel is a DM. A cron set to DM posts to the first allowed user.

## Disconnect

Choose **Remove** under the bot token, then **Save changes**.

## When it fails

| Message                                                                                                                      | What to do                                                                                    |
| ---------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------- |
| Didn't connect, with Discord's reason                                                                                        | Visor stops retrying a rejected token until you save a new one. Reset the token and paste it. |
| Provide a bot token from the Discord developer portal, Discord user IDs and an optional channel ID. IDs are 17 to 20 digits. | Check you copied IDs, not names, and the whole token.                                         |
| Visor can't post in that Discord channel.                                                                                    | Give the bot permission to send messages and create threads in the channel.                   |
| Visor can only open threads in server text channels.                                                                         | Use a text channel or a DM as the home channel.                                               |

Visor retries other connection failures on its own, waiting longer each time, up to five minutes.
