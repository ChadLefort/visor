---
title: Voice
description: Sentinel, what was heard and Visor's reply on the wall frame while a Home Assistant voice satellite talks.
---

When a [Home Assistant voice satellite](/docs/connect/voice/#connect-home-assistant-voice) talks to Visor, the [wall frame](/docs/frame/overview/) shows Sentinel listening, thinking and speaking, with what it heard and Visor's reply. Settings, Frame lists the satellites under **Where it shows**. Set up voice first. [Voice](/docs/connect/voice/) has the steps, and [Using voice](/docs/using/voice/) explains how the day's chat works.

- **Over the photos or the night clock**, Sentinel and the words sit in a panel along the bottom, so the rest stays in view.
- **Over the tabs**, they fill the screen.
- **After the satellite goes quiet**, the reply stays up for about eight seconds, then the frame goes back to what it showed. Close hides that exchange until the satellite starts another.

While a voice screen shows, it comes before the [doorbell](/docs/frame/cameras/#the-doorbell), which shows after if it's still within its minute.

## Talk about a chat

A chat opened from Today's Working or Needs you has **Talk about it**. It starts the first idle voice satellite listening, and what you say next goes to that chat instead of the day's Home Assistant chat. **Stop listening** sends it back to the day's chat. Home Assistant has no way to stop a satellite mid-listen, so it may still hear you. After a minute, or once the satellite answers, voice goes back to the day's chat.

A chat on a [linked instance](/docs/settings/instances/#link-instances) has no **Talk about it**, since voice answers only this instance's chats.
