---
title: Voice
description: Record voice messages, hear Visor reply and pick its voice.
---

## Record and listen

Voice runs locally via ffmpeg, Whisper for transcription, and Piper for speech, storing data in `~/.config/visor/voice`. See [Set up voice](/docs/connect/voice/) to install them.

Use the composer mic in any chat, ticket, or subagent. The desktop app requests macOS microphone access on first use, and Visor sends the message once Whisper transcribes it. Discord voice messages use the same transcription and receive voice replies.

Recordings save in `voice/clips` with their length and waveform; Visor reads the transcript Whisper made when you sent it.

### Enable spoken replies in the app

Spoken replies start off. Once Piper is installed:

- Bot, Voice, **Listen on Visor's replies** enables spoken replies globally.
- `/voice` in a composer toggles the current chat for this browser or iPhone, overriding the global switch.

When enabled, replies to voice messages speak automatically and text replies offer **Listen**. On iPhone, **Listen** also sits beside **Comment** when you select text in a reply. Speech caches once per voice and wording beside recordings.

In projectless chats, agents can load `voice_note` via `tool_search` to send spoken clips like briefings, playing below the reply in Visor or as a follow-up voice message on Discord.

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

Each day's Assist requests share one Home Assistant chat named for that day. Visor replies in one or two plain sentences without Markdown and executes clear actions without asking, except locks, garage doors, and alarms.

It also manages [todos and calendar](/docs/using/planning/#add-todos-and-events-from-a-chat) items like adding todos, completing tasks, or checking and scheduling events.

Voice's **Model** setting picks model and thinking level, moving today's chat on save; clear to restore your default. **Fast mode** speeds up replies on models with a fast tier. Home Assistant reopens the mic when Visor asks a question with options and whenever the spoken reply ends with `?`, staying closed otherwise so speakers do not hear themselves.

### Timeouts

Home Assistant transcribes speech itself and sends Visor only text, giving up on a request after 60 seconds. Requests running past 50 seconds speak "still on it" while finishing in chat.
