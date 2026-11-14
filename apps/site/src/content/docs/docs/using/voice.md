---
title: Voice
description: Record voice messages, hear Visor reply and pick its voice.
---

## Record and listen

Voice processing runs locally. Whisper hears messages and Piper speaks replies, both through ffmpeg, using `~/.config/visor/voice`.

[Set up voice](/docs/connect/voice/) covers installing ffmpeg, Whisper and Piper.

The composer mic records in every conversation, including tickets and subagents, then sends after Whisper transcribes it. Discord voice messages use the same transcription. Recordings stay in `voice/clips` and appear as players with waveforms and transcripts; Visor reads the words. The desktop app asks macOS for microphone access on the first recording.

A reply to a Discord voice message returns as a voice message.

### Enable spoken replies in the app

Visor's voice starts off in every app conversation. Once Piper is configured:

- Bot, Voice, **Listen on Visor's replies** turns it on everywhere.
- `/voice` in a composer toggles that conversation for this browser, overriding the global switch.

While enabled, replies to voice messages include speech and other replies offer Listen. Speech is generated once per voice and wording and cached beside recordings, so switching voices never replays the other voice's clips.

Projectless chats can deliberately speak through `voice_note`, loaded through `tool_search`, such as for a briefing. Its clip plays below the app reply and accompanies it as a Discord voice message.

### Choose a voice

Bot, Voice, **Visor speaks as** picks the Piper voice for everything Visor says: Listen and spoken replies in the app, `voice_note` and Discord voice replies. The choice applies to every device, and **Preview** plays the selected voice.

| Voice              | Model                                                                                          | License    |
| ------------------ | ---------------------------------------------------------------------------------------------- | ---------- |
| GLaDOS, by default | [dnhkng/GlaDOS](https://github.com/dnhkng/GlaDOS)                                              | MIT        |
| HAL 9000           | [campwill/HAL-9000-Piper-TTS](https://huggingface.co/campwill/HAL-9000-Piper-TTS), by campwill | Apache-2.0 |

Each voice downloads into the voice folder the first time Visor speaks in it, from a pinned release or commit. Visor checks the model and its config against pinned SHA-256 checksums and deletes a download that doesn't match. HAL 9000's model is about 64 MB.

## Home Assistant voice

With [Home Assistant voice](/docs/connect/voice/#connect-home-assistant-voice) set up, Home Assistant assistants can send speech or typed Assist requests to Visor and speak its replies.

### Conversation and model behavior

Each day's spoken and typed Assist requests share one Home Assistant chat named for that day. Visor answers in one or two sentences without Markdown and acts on clear requests without asking first, except for locks, garage doors and alarms.

It also keeps your [to-dos and calendar](/docs/using/planning/#add-to-dos-and-events-from-a-chat): "add cat litter to my to-dos", "mark garbage day done", "what's on my calendar tomorrow" or "put the dentist on my calendar Tuesday at 3".

Voice's Model setting selects the model and thinking level; a faster model shortens response time. Saving changes also moves today's chat to that model. Clearing the setting returns to your default. Voice's Fast mode similarly changes speed for models with a fast tier.

The assistant keeps listening only when Visor asks a question with options. Reopening its mic after any question would let a speaker hear its own reply.

### Timeouts

A request still running after 50 seconds receives a spoken "still on it". The final answer remains in the chat.

Visor waits up to two minutes for a reply before the connection gives up, which also covers Whisper working through a long recording.
