---
title: Voice
description: Record voice messages, hear Visor reply and pick its voice.
---

## Record and listen

Voice runs on your computer. Whisper transcribes messages and Piper speaks replies. Both run through ffmpeg and use `~/.config/visor/voice`.

[Set up voice](/docs/connect/voice/) covers installing ffmpeg, Whisper and Piper.

The composer mic records in every conversation, including tickets and subagents. Visor sends the message once Whisper has transcribed it. Discord voice messages go through the same transcription. Recordings stay in `voice/clips` and show as players with a waveform and transcript. Visor reads the transcript. The desktop app asks macOS for microphone access on the first recording.

A reply to a Discord voice message returns as a voice message.

### Enable spoken replies in the app

Spoken replies start off in every app conversation. Once Piper is set up:

- Bot, Voice, **Listen on Visor's replies** turns it on everywhere.
- `/voice` in a composer toggles that conversation for this browser, overriding the global switch.

While it's on, replies to voice messages come with speech and other replies offer Listen. Visor generates speech once for each voice and wording and caches it beside the recordings. Switching voices never replays the other voice's clips.

In a projectless chat, the agent can choose to speak with `voice_note`, which it loads through `tool_search`. A briefing is one use. The clip plays below the reply in the app, and on Discord it follows the reply as a voice message.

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

Voice's Model setting picks the model and thinking level. A faster model answers sooner. Saving a change also moves today's chat to that model. Clear the setting to go back to your default. Voice's Fast mode also answers sooner, on models with a fast tier.

The assistant keeps listening only when Visor asks a question with options. If it reopened its mic after every question, a speaker could hear its own reply.

### Timeouts

A request still running after 50 seconds gets a spoken "still on it". The final answer still lands in the chat.

Visor waits up to two minutes for a reply before the connection gives up. That also leaves time for Whisper to work through a long recording.
