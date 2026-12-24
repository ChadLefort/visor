---
title: Voice
description: Visor, what was heard and Visor's reply on the wall frame while a Home Assistant voice satellite talks.
---

When a [Home Assistant voice satellite](/docs/connect/voice/#connect-home-assistant-voice) talks to Visor, the [wall frame](/docs/frame/overview/) displays Visor listening, thinking and speaking alongside your transcript and Visor's reply. Connected satellites appear under **Where it shows** in Settings, Frame in the Mac and web apps. See [Voice](/docs/connect/voice/) for setup and [Using voice](/docs/using/voice/) for daily chat behavior.

- Over photos or the night clock, Visor and text sit in a bottom panel.
- Over tabs, they fill the screen.
- Replies stay visible for about eight seconds after playback ends, or tap Close to dismiss immediately.

Active voice screens take priority over the [doorbell](/docs/frame/cameras/#the-doorbell), which appears afterward if still within its one-minute window.

## Talk about a chat

Chats opened from Today's Working or Needs you include **Talk about it**, which wakes the first idle voice satellite and routes your next utterance to that chat instead of the daily Home Assistant chat. Tap **Stop listening** to switch routing back (Home Assistant cannot abort a satellite mid-listen, so it may still capture audio). Routing resets to the daily chat after one minute or once the satellite replies.

Chats from a [linked instance](/docs/settings/instances/#link-instances) omit **Talk about it** because voice only serves the local instance.
