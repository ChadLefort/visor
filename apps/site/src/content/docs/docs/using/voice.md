---
title: Voice
description: Dictate messages, talk with Visor in voice mode, hear its replies and pick its voice.
---

## Dictate

Voice runs locally via ffmpeg, Whisper for transcription, and Piper for speech, storing data in `~/.config/visor/voice`. See [Set up voice](/docs/connect/voice/) to install them. The Mac app's mic needs none of them, because the app has its own dictation engine.

Press the composer mic, or ⌃⌥⇧⌘D, to dictate into the message box, as on iPhone. The bar shows the mic's level while you talk; press the key again or the check to finish, or Esc or the cross to cancel. Your words fade in after whatever you'd typed, ready to edit and send. The desktop app requests macOS microphone access on first use. In the Mac app the key works in a chat. Rebind it in **Settings, Keyboard**.

Dictation in the web app uses its own light Whisper model, the iPhone's list: Tiny (75 MB), Base (142 MB, the default) or Small (466 MB). Pick one under Bot, Voice, **Dictation model**. The first dictation downloads it in the background from a pinned whisper.cpp commit and checks its SHA-256; until then, any model already downloaded stands in.

In the Mac app, pick the **Speech engine** under Bot, Voice, **Dictation in this app**. **Apple**, the default, transcribes on your Mac. For **Whisper**, first download one of the same three models there. Dictation keeps no recording in either app.

Discord voice messages use `whisper.bin`, receive voice replies, and save in `voice/clips` with their length and waveform.

## Voice mode

In the web app, `/voice` in a chat turns on voice mode for it. The message box becomes the dictation bar and keeps listening: pause for a moment after you speak and Visor sends what you said, reads its reply aloud, then listens again. It stops listening while it talks, so it never hears itself. Press ⌃⌥⇧⌘D or the mic in the bar to mute and unmute; the cross, or `/voice` again, ends voice mode. A chat you come back to in voice mode opens muted, so the mic only opens when you ask.

The Mac app has **Talk to Visor** instead. Press ⌥Space in any app, or choose it from the toolbar, the File menu or the menu bar, then ask out loud. Visor answers once you pause. With Visor's window in front it opens a drawer, where **Hands-free** keeps listening after each answer. The iPhone app has it too, and **Action button** in its Settings shows how to start it from that button. There are [widgets, controls and Siri phrases](/docs/using/iphone/#widgets-and-controls) for it too.

### Enable spoken replies in the app

Spoken replies start off. Once Piper is installed:

- Bot, Voice, **Listen on Visor's replies** enables spoken replies globally.
- `/voice` in a composer turns voice mode on for the current chat in this browser, and off again, which also silences that chat's replies. In the Mac and iPhone apps it toggles spoken replies for the chat.

When enabled in the web app, the newest reply that arrives while a chat is open reads itself aloud, as do replies to voice messages, and the rest offer **Listen**. The Mac and iPhone apps read only replies to voice messages aloud. There, **Listen** also sits beside **Comment** when you select text in a reply, in the right-click menu on the Mac. Speech caches once per voice and wording beside recordings.

In projectless chats, agents can load `voice_note` via `tool_search` to send spoken clips like briefings, up to 4,000 characters or about four minutes, playing below the reply in Visor or as a follow-up voice message on Discord.

### Choose a voice

Bot, Voice, **Visor speaks as** sets the Piper voice across devices for app speech, `voice_note`, and Discord replies, with **Preview**.

| Voice           | Model                                                                                          | License    |
| --------------- | ---------------------------------------------------------------------------------------------- | ---------- |
| GLaDOS, default | [dnhkng/GlaDOS](https://github.com/dnhkng/GlaDOS)                                              | MIT        |
| HAL 9000        | [campwill/HAL-9000-Piper-TTS](https://huggingface.co/campwill/HAL-9000-Piper-TTS), by campwill | Apache-2.0 |

Voices download into `~/.config/visor/voice` on first use from a pinned release or commit and verify against SHA-256 checksums, deleting mismatches. HAL 9000 is ~64 MB.

## Home Assistant voice

With [Home Assistant voice](/docs/connect/voice/#connect-home-assistant-voice) set up, Home Assistant sends spoken or typed Assist requests to Visor and speaks replies.

### Conversation and model behavior

Each day's Assist requests share one Home Assistant chat named for that day. Visor replies in one or two plain sentences without Markdown and executes clear actions without asking.

Speech gets misheard, so locks, garage doors, gates, doors and alarms wait for your yes. Visor holds the call itself, whichever model you use, and asks something like "Unlock the front door?" Your next message has to answer within five minutes, and the model reads whether that answer was a yes. One yes covers what Visor asked about, once. This also applies when a group, a scene, a script or an automation would reach one of them. Stopping a door that's moving never waits. A chat that an agent started waits the same way, so handing the request to another chat doesn't skip your yes.

The same goes for a Discord voice message, and for what you say to a chat open on the wall frame. What you type in other chats runs right away.

Visor can't recognize an opener that Home Assistant lists as a plain switch or button. The model is told to ask before using one, but nothing stops it. A chat or cron you start by voice isn't checked either.

It also manages [todos and calendar](/docs/using/planning/#add-todos-and-events-from-a-chat) items like adding todos, completing tasks, or checking and scheduling events.

The **Model** setting under Bot, Connectors, Home Assistant picks model and thinking level, moving today's chat too; clear to restore your default. **Fast mode** speeds up replies on models with a fast tier. Home Assistant reopens the mic when Visor asks a question with options and whenever the spoken reply ends with `?`, staying closed otherwise so speakers do not hear themselves.

### Timeouts

Home Assistant transcribes speech itself and sends Visor only text, giving up on a request after 60 seconds. Requests running past 50 seconds speak "still on it" while finishing in chat.
