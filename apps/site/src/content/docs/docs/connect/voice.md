---
title: Voice
description: Install the local speech tools Visor uses to hear and speak, allow the microphone, and connect Home Assistant's voice assistants.
---

Visor hears and speaks on your own machine. Whisper turns voice messages into text and Piper speaks replies, both through ffmpeg. Nothing goes to a cloud speech service. [Using voice](/docs/using/voice/) covers recording, listening and choosing a voice.

## Install the speech tools

On a checkout, `bun run setup` installs them where it can. With Homebrew, on macOS or Linux, it installs ffmpeg, whisper.cpp and uv, then Piper through uv. On Linux without Homebrew it gets ffmpeg and pipx from apt, and you build `whisper-cli` yourself from [whisper.cpp](https://github.com/ggml-org/whisper.cpp).

To install them by hand on macOS:

```sh
brew install ffmpeg whisper-cpp uv
uv tool install piper-tts
```

Then save a Whisper ggml model as `whisper.bin` in `~/.config/visor/voice`, for example `ggml-base.en.bin` from [whisper.cpp's models](https://huggingface.co/ggerganov/whisper.cpp).

Open **Bot**, **Voice** to check. Until everything is there it says "Finish setting up speech" and lists what's still missing, like "ffmpeg (brew install ffmpeg)". Visor checks hearing and speaking separately, so you can have one without the other.

## Allow the microphone

The desktop app asks macOS for microphone access on your first recording. If you denied it, Visor says "Visor can't use the microphone. Allow it in System Settings, Privacy & Security, Microphone." Turn Visor on there and record again.

## Turn on spoken replies

Bot, Voice, **Listen on Visor's replies** gives every reply a Listen button, and voice messages get a spoken reply. `/voice` in a composer changes it for one conversation. **Visor speaks as** picks the voice, with **Preview**. Each voice downloads the first time Visor uses it.

## Connect Home Assistant voice

This lets Home Assistant's voice assistants send speech or typed Assist requests to Visor and speak its replies. It needs [Home Assistant connected](/docs/connect/home-assistant/) and [Share on this network](/docs/settings/instances/#share-on-this-network) on, so Home Assistant can reach Visor at its network name, like `visor-m3.local`. Without sharing, the card says "Voice needs Share on this network, in Settings, Instances, so Home Assistant can reach Visor."

Anyone who can speak or type to that assistant reaches an ordinary, unsandboxed Visor chat, with a shell on this machine and your connected accounts. Pair it only with assistants that only people you trust can use.

1. In Bot, Connectors, Home Assistant, choose **Set up voice**. Visor shows a **Setup code** once. It holds Visor's address, a Home Assistant key and the certificate's fingerprint, which Home Assistant pins instead of trusting your local CA.
2. Copy the `custom_components/visor` folder from Visor's repository, at `apps/home-assistant/custom_components/visor`, into Home Assistant's `custom_components` folder, and restart Home Assistant. From a checkout, `bun run home-assistant:copy -- <config>` does it, where `<config>` is Home Assistant's config folder (the one holding `configuration.yaml`), as a local path or `host:/path` over SSH. Run it again to update the integration.
3. In Home Assistant, open Settings, Devices & services, **Add integration**, choose **Visor** and paste the code.
4. Under Settings, Voice assistants, choose Visor as an assistant's conversation agent.

Each day's requests share one chat. It starts with Home Assistant, todos and the calendar ready to use, so a request doesn't wait while Visor finds them. Each request carries the time it was asked, so "what time is it" or "remind me tomorrow" needs no lookup. When a reply asks you something, the assistant keeps listening for your answer, so you don't say the wake word again. For the quickest replies, set the voice model's thinking to Off under Bot, Connectors, Home Assistant.

**New setup code** replaces the old key. **Turn off voice** removes it.

## Theme a Voice PE's light ring

A Home Assistant Voice Preview Edition can light its ring in your Visor theme. Turn on **Match the theme** under Bot, Connectors, Home Assistant, **Voice PE light ring**. Visor finds each Voice PE's LED Ring light through Home Assistant and changes no other light.

Whenever Visor connects to Home Assistant, and whenever you choose or edit a theme, Visor sets each ring to the theme's accent at the **Brightness** you pick. **While idle** chooses whether the ring then stays off or glows in the accent. Off still keeps the color for the listening and thinking animations. The official firmware uses the same brightness for both, at least 20%.

This works with the Voice PE's factory firmware, with a build of the official firmware from the ESPHome Device Builder, and with Visor's firmware below. The official animations take their color from the LED Ring light. They keep their own motion, and errors and the mute markers stay red. Visor finds a Voice PE by the maker and model Home Assistant lists for it. For a Device Builder build, it looks for an LED Ring light and a voice assistant on the same device. Visor sends a ring only what it's missing, so restarting Home Assistant doesn't flash it.

### Visor's Voice PE firmware

Visor's firmware for the Voice PE also moves the ring like Sentinel, in your theme's colors:

| Voice phase | The ring                                                       |
| ----------- | -------------------------------------------------------------- |
| Wake        | Rises to the accent in about 180 ms                            |
| Listening   | Breathes unevenly in the accent, every 2.6 s                   |
| Thinking    | A 3-LED arc steps across the top half and back, 1.4 s a cycle  |
| Speaking    | Pulses in the accent with uneven peaks, every 1.1 s            |
| Error       | Pulses in the theme's danger color three times                 |
| Muted       | The microphone and speaker markers in the theme's danger color |

Everything else, like timers, volume, the headphone jack, setup and factory reset, is the official firmware's. Visor sends the whole palette to it each time it themes the ring.

You install it yourself from Home Assistant's ESPHome Device Builder add-on:

1. In the Device Builder, find the Voice PE under Discovered and choose **Take control**, then give it a name and install the YAML it offers. This keeps the official firmware but builds it on your Device Builder.
2. Open the device's YAML (**Edit**). Note its `name`, `friendly_name` and the `api` `encryption` `key`.
3. Replace the whole file with [`visor-voice-pe.yaml`](https://github.com/ChadLefort/visor/blob/main/apps/home-assistant/esphome/visor-voice-pe.yaml) from Visor's repository, at `apps/home-assistant/esphome/`. Under `substitutions`, put back your `name` and `friendly_name`, and set `api_encryption_key` to the key you noted.
4. Choose **Install**, then **Wirelessly**. The first build takes a while.

Home Assistant keeps the device and its entities. Visor finds the firmware by its `set_visor_palette` action.

To go back to the official firmware, replace the YAML with the one the Device Builder made in step 1 (`packages:` pointing at `github://esphome/home-assistant-voice-pe/home-assistant-voice.yaml`) and install it wirelessly again. To return to the factory build with Nabu Casa's updates, use the [Voice PE web installer](https://esphome.github.io/home-assistant-voice-pe/) over USB.

## When it fails

| Message                                                                 | What to do                                                                |
| ----------------------------------------------------------------------- | ------------------------------------------------------------------------- |
| Visor can't hear yet: set up speech under Bot, Voice.                   | Install ffmpeg and whisper.cpp and add `whisper.bin`, as above.           |
| Visor didn't catch any words. Try again a little closer to the mic.     | The recording was silent or too quiet.                                    |
| Couldn't download the voice                                             | Check the network, then preview the voice again.                          |
| The voice didn't match its published checksum, so Visor deleted it.     | Try again later. Visor only keeps a download that matches.                |
| Turn on Share on this network first, so Home Assistant can reach Visor. | Set a password, turn on **Share on this network**, then **Set up voice**. |
