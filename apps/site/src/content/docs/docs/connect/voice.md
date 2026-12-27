---
title: Voice
description: Install the local speech tools Visor uses to hear and speak, allow the microphone, and connect Home Assistant's voice assistants.
---

Visor speaks replies with Piper, and uses Whisper to transcribe Discord voice messages and what you dictate in a browser. Both work through ffmpeg on the machine running Visor, with no cloud speech service. The Mac and iPhone apps have their own dictation engine, so dictating there needs none of the tools below. [Using voice](/docs/using/voice/) covers recording, playback and picking voices.

## Install the speech tools

In a checkout, `bun run setup` installs what it can. With Homebrew (macOS or Linux), it installs `ffmpeg`, `whisper.cpp`, `uv` and Piper via `uv`. On Linux without Homebrew, it installs `ffmpeg` and `pipx` from apt, and you build `whisper-cli` from [whisper.cpp](https://github.com/ggml-org/whisper.cpp).

To install manually on macOS:

```sh
brew install ffmpeg whisper-cpp uv
uv tool install piper-tts
```

To let Visor hear Discord voice messages, save a Whisper ggml model (such as `ggml-base.en.bin` from [whisper.cpp's models](https://huggingface.co/ggerganov/whisper.cpp)) as `~/.config/visor/voice/whisper.bin`. Nothing else uses that file.

Check **Bot**, **Voice** to verify setup. Hearing and speaking are checked independently, so you can enable either alone. If you skip `whisper.bin`, the page keeps listing it as missing.

## Allow the microphone

The desktop app requests macOS microphone permission on your first recording. If denied, enable Visor under System Settings, Privacy & Security, Microphone and try again. In a browser, allow the microphone in the site's settings. Browsers offer it only on https or localhost.

## Set up dictation

For dictation in a browser, pick a Whisper model under Bot, Voice, **Dictation model**. It downloads the first time you dictate.

The Mac app sets its own **Speech engine** under Bot, Voice, **Dictation in this app**. **Apple** is the default. If you pick **Whisper**, download one of the models listed below it first. On iPhone, the same choice is in Settings, **Voice**.

## Turn on spoken replies

Under Bot, Voice, enable **Listen on Visor's replies** to add a Listen button to replies. The web app also reads each new reply aloud. The Mac and iPhone apps do that only for replies to voice messages. In the web app, `/voice` puts one chat in voice mode. In the Mac and iPhone apps, it turns spoken replies on or off for one chat. Pick a voice under **Visor speaks as** with **Preview**. Voices download on first use.

## Connect Home Assistant voice

Home Assistant voice assistants can send spoken or typed Assist requests to Visor and speak its replies. You need [Home Assistant connected](/docs/connect/home-assistant/) and [Share on this network](/docs/settings/instances/#share-on-this-network) enabled so Home Assistant can reach Visor on your LAN (such as `visor-m3.local`).

Anyone able to talk or type to that assistant gets an ordinary, unsandboxed Visor chat with a shell and your connected accounts. Pair only trusted assistants.

1. Under Bot, Connectors, Home Assistant, turn on **Voice** to generate a one-time **Setup code** containing Visor's address, a key and the certificate fingerprint.
2. Copy `apps/home-assistant/custom_components/visor` into Home Assistant's `custom_components` directory and restart Home Assistant. From a checkout, run `bun run home-assistant:copy -- <config>` where `<config>` is the directory containing `configuration.yaml` (local path or `host:/path` over SSH). Re-run to update.
3. In Home Assistant, open Settings, Devices & services, **Add integration**, choose **Visor** and paste the code.
4. Under Settings, Voice assistants, set Visor as the assistant's conversation agent.

Each day's requests share one chat preloaded with Home Assistant, todos, calendar and the request timestamp. When Visor asks a follow-up question, the assistant keeps listening without needing the wake word again. Voice chats never start a Live Activity. A reply that comes too late to be spoken, or never reaches the assistant, notifies you for typed Assist requests but stays quiet for requests spoken to a voice satellite or the iPhone. For faster replies, set the voice model's thinking to Off under Bot, Connectors, Home Assistant.

Use **New setup code** to rotate the key, or turn **Voice** off to remove it. On iPhone the buttons are in Settings, Connectors, Home Assistant.

The setup code pins Visor's current certificate. When Visor renews it (about once a year), its `.local` name changes, or it joins or leaves an [instance group](/docs/settings/instances/#link-instances), the assistant says Visor's certificate changed. Make a new setup code and paste it under the Visor integration's **Reconfigure** in Home Assistant.

## Theme a Voice PE's light ring

Turn on **Voice PE light ring** under Bot, Connectors, Home Assistant to match Home Assistant Voice Preview Edition rings to your Visor theme. Visor updates each Voice PE's LED Ring light when it connects and when the theme changes. **While idle** sets whether the ring is off or glows in the accent. **Brightness** covers that glow and the voice animations. Official firmware uses the same brightness for both, 20% at the least.

This works with factory firmware, ESPHome Device Builder builds and Visor's firmware below. Official animations use the LED Ring color while keeping their own motion and red error/mute indicators. Visor sends updates only when values differ so Home Assistant restarts do not flash the ring.

### Visor's Voice PE firmware

Visor's firmware animates the Voice PE ring like Visor in your theme's colors while keeping all official behavior (timers, volume, headphone jack, setup and factory reset):

| Voice phase | Ring behavior                                                    |
| ----------- | ---------------------------------------------------------------- |
| Wake        | Rises to the accent in ~180 ms                                   |
| Listening   | Breathes unevenly in the accent every 2.6 s                      |
| Thinking    | Sweeps LEDs 3-6-9 across the speaker half every 1.4 s            |
| Speaking    | Pulses fixed `#286558` (Visor's outer ring color) every 1.1 s    |
| Error       | Pulses three times in the theme's danger color                   |
| Muted       | Lights the microphone and speaker markers in fixed `#ff0800` red |

Install it from Home Assistant's ESPHome Device Builder add-on:

1. Find the Voice PE under Discovered, choose **Take control**, name it and install the default YAML.
2. Open **Edit** on the device YAML and note its `name`, `friendly_name` and `api` `encryption` `key`.
3. Replace the file with [`visor-voice-pe.yaml`](https://github.com/ChadLefort/visor/blob/main/apps/home-assistant/esphome/visor-voice-pe.yaml) from `apps/home-assistant/esphome/`, restoring `name`, `friendly_name` and `api_encryption_key` under `substitutions`.
4. Choose **Install**, **Wirelessly** (the first build takes a while).

Home Assistant keeps the existing device and entities, and Visor detects the firmware via its `set_visor_palette` action.

To revert to official firmware, restore the step 1 YAML (`packages:` pointing to `github://esphome/home-assistant-voice-pe/home-assistant-voice.yaml`) and install wirelessly. To restore factory firmware with Nabu Casa updates, use the [Voice PE web installer](https://esphome.github.io/home-assistant-voice-pe/) over USB.

## When it fails

| Problem                  | What to do                                                                          |
| ------------------------ | ----------------------------------------------------------------------------------- |
| Speech input unavailable | Install `ffmpeg` and `whisper.cpp`. Discord voice messages also need `whisper.bin`. |
| No words recognized      | Recording was silent or too quiet. Speak closer to the microphone.                  |
| Voice download failed    | Check your network and preview the voice again.                                     |
| Voice checksum mismatch  | Retry later. Visor deletes downloads that fail verification.                        |
| Network sharing disabled | Set a password, turn on **Share on this network**, then **Voice**.                  |
