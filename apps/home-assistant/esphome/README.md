# Visor's Voice PE firmware

`visor-voice-pe.yaml` is ESPHome firmware for the Home Assistant Voice Preview Edition (Voice PE). It imports [esphome/home-assistant-voice-pe](https://github.com/esphome/home-assistant-voice-pe) release `26.9.0` as an ESPHome package and restyles the LED ring animations to match Visor's mascot in the active theme's colors.

## Theming without this firmware

Visor themes factory firmware or Device Builder builds of the official YAML when **Match the theme** is enabled under Bot, Connectors, Home Assistant, **Voice PE light ring** (`apps/app/src/server/home-assistant/voice-pe.ts`).

- **Discovery.** Matches an ESPHome light named `LED Ring` (or ending in `_led_ring`) on a Nabu Casa Home Assistant Voice device or any device with an ESPHome `assist_satellite` entity (needed for Device Builder builds listed as Espressif). Standalone LED strips are ignored.
- **Sync.** On connect, recovery, theme change, or setting change, Visor calls `light.turn_on` with the theme's `accent` RGB and brightness, then `light.turn_off` unless **While idle** is Glow. Unchanged rings are skipped, self-changes do not loop, and failing rings back off independently.
- **Custom palette.** Calls `esphome.<name>_set_visor_palette` on devices exposing that action (this firmware only).

Official animations read `id(led_ring).current_values` even while off (at >=20% brightness), so turning the ring off keeps the color. Error pulses and mute markers stay red.

## What this firmware changes

| Phase           | Official                       | Visor                                                           |
| --------------- | ------------------------------ | --------------------------------------------------------------- |
| Wake            | Slow spin, 100 ms a step       | Whole ring rises to `accent` in about 180 ms and holds          |
| Listening       | Fast spin, 50 ms a step        | Whole ring breathes unevenly in `accent`, 2.6 s loop            |
| Thinking        | Two LEDs blink, 10 ms a step   | 3-LED arc steps across the speaker half and back, 1.4 s a cycle |
| Speaking        | Fast reverse spin, 50 ms       | Whole ring pulses in `#286558` with uneven peaks, 1.1 s loop    |
| Error           | Red pulse until the phase ends | `danger` pulse, 1 s, three times, then dark                     |
| Muted or silent | Red markers                    | The same markers in `#ff0800`                                   |

Breathing and pulse keyframes match the frame's mascot halo; the thinking arc tracks LEDs 3 through 6 to 9 across the speaker half (centered on LED 6) between the microphone markers.

Additional firmware changes:

- Adds `set_visor_palette` accepting `[r, g, b]` arrays (0 to 255) for `accent`, `warning`, `danger`, and `info`, persisted in globals (defaulting to One Dark). No effect reads `warning` or `info`, so Visor sends them empty, which keeps a channel's stored color, and themes the firmware only when `accent` and `danger` are plain hex.
- Fixes two substitutions across all themes (`visor_muted_color` at `#ff0800` and `visor_speaking_color` at `#286558`).
- Sets the ESPHome project to `Nabu Casa.Home Assistant Voice PE` at version `26.9.0-visor.2` so Home Assistant and Visor recognize the device.
- Pins the `voice_kit` external component to release `26.9.0` instead of upstream `dev`.

Timers, volume, headphone ripples, center button, Improv, status twinkles, and factory reset remain unchanged. There is no Nabu Casa update entity, so Home Assistant will not prompt to overwrite this build.

## Install it

Adopt the Voice PE in Home Assistant's ESPHome Device Builder add-on first.

1. Find the Voice PE under Discovered in Device Builder, choose **Take control**, name it, and install the generated official YAML.
2. Open **Edit** on the device and record its `name`, `friendly_name`, and `api` `encryption` `key`.
3. Replace the file with `visor-voice-pe.yaml`, set `name`, `friendly_name`, and `api_encryption_key` under `substitutions`, and keep Device Builder's `wifi_ssid` and `wifi_password` secrets.
4. Click **Install**, then **Wirelessly**. The first compile downloads the ESP-IDF toolchain and takes several minutes.

Validation fails on `REPLACEME` placeholders until `name` and `api_encryption_key` are filled in.

## Go back to the official firmware

- **Keep Device Builder control.** Restore the YAML from step 1 pointing `packages:` at `github://esphome/home-assistant-voice-pe/home-assistant-voice.yaml` and install wirelessly.
- **Return to factory firmware.** Flash over USB via the [Voice PE web installer](https://esphome.github.io/home-assistant-voice-pe/).

## Maintainers

### Updating the upstream pin

Release `26.9.0` is pinned in three places in `visor-voice-pe.yaml` (the header comment, the `packages:` `@26.9.0` line, and the `voice_kit` `external_components` `ref`), with project `version` formatted as `<release>-visor.<n>`.

1. Pick the target release on [esphome/home-assistant-voice-pe](https://github.com/esphome/home-assistant-voice-pe/tags) and inspect its `home-assistant-voice.yaml` diff.
2. Verify all extended IDs still exist (`voice_assistant_leds`, `led_ring`, the six `control_leds_voice_assistant_*_phase` and `control_leds_muted_or_silent` scripts, `master_mute_switch`, `external_media_player`, and brightness logic). Port any upstream changes to Muted or Silent into Visor's override.
3. Check `esphome: min_version` and compile in `/tmp` to keep build caches out of the repo:

   ```sh
   mkdir -p /tmp/voice-pe && cp visor-voice-pe.yaml /tmp/voice-pe/ && cd /tmp/voice-pe
   printf 'wifi_ssid: test\nwifi_password: test-password\n' > secrets.yaml
   esphome -s name voice-pe-test -s api_encryption_key "$(openssl rand -base64 32)" config visor-voice-pe.yaml
   esphome -s name voice-pe-test -s api_encryption_key "$(openssl rand -base64 32)" compile visor-voice-pe.yaml
   ```

4. Update all three pins and the project version.

### How the overrides work

ESPHome merges packages by key, merges lists of items with `id` via `!extend`, and concatenates other lists.

- Custom effects append to `voice_assistant_leds` via `!extend` because effects have no IDs and cannot be edited in place.
- Each extended phase script writes `then:` as a single mapping rather than a list, replacing the upstream action list instead of prepending to it.
- Appending the pinned `voice_kit` entry to `external_components` overrides the upstream entry because ESPHome resolves later entries first.
- Sound files still resolve from upstream `dev` via upstream substitutions.
