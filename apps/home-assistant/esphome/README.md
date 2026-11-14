# Visor's Voice PE firmware

`visor-voice-pe.yaml` is ESPHome firmware for the Home Assistant Voice Preview Edition (Voice PE). It is the official firmware, [esphome/home-assistant-voice-pe](https://github.com/esphome/home-assistant-voice-pe) at release `26.9.0`, pulled in as an ESPHome package, with the LED ring's voice animations restyled to move like Visor's Sentinel in the active theme's colors.

## Theming without this firmware

Visor also themes the ring of a Voice PE on its factory firmware, or on a Device Builder build of the official firmware. With **Match the theme** on under Bot, Connectors, Home Assistant, **Voice PE light ring**, Visor (`apps/app/src/server/home-assistant/voice-pe.ts`):

- finds the rings in Home Assistant's registries: an ESPHome light whose original name is LED Ring (or whose entity id ends in `_led_ring`) on a device that is either listed as Nabu Casa, Home Assistant Voice (the factory firmware's and this firmware's ESPHome project) or has an ESPHome `assist_satellite` entity too. A Device Builder build of the official YAML has no project, so Home Assistant lists it as Espressif and only the satellite rule finds it. An ESPHome LED strip with no voice satellite on the same device is never matched, and Visor never calls a service on any other light;
- when Home Assistant connects, a ring comes back from unavailable, the theme changes or the choices change, calls `light.turn_on` with the theme's `accent` as `rgb_color` and the chosen brightness, then `light.turn_off` unless **While idle** is Glow. It sends only what differs: a ring Visor already themed, or one reporting the right color and brightness while on, isn't touched, so a Home Assistant restart doesn't flash the rings. Its own on and off never start another sync, and a ring or firmware that refuses a call is tried again later, less often each time, without holding the others back;
- also calls `esphome.<name>_set_visor_palette` on every device that has that action, which only this firmware has.

The official animations read the LED Ring light's color every frame (`id(led_ring).current_values`), whether the light is on or off, at the LED Ring's brightness but at least 20%. So turning the ring off after setting it keeps the color for them. Their error pulse and mute markers stay red.

## What this firmware changes

| Phase           | Official                       | Visor                                                        |
| --------------- | ------------------------------ | ------------------------------------------------------------ |
| Wake            | Slow spin, 100 ms a step       | Whole ring rises to `accent` in about 180 ms and holds       |
| Listening       | Fast spin, 50 ms a step        | Whole ring breathes unevenly in `accent`, 2.6 s loop         |
| Thinking        | Two LEDs blink, 10 ms a step   | 3-LED arc steps across the top half and back, 1.4 s a cycle  |
| Speaking        | Fast reverse spin, 50 ms       | Whole ring pulses in `#286558` with uneven peaks, 1.1 s loop |
| Error           | Red pulse until the phase ends | `danger` pulse, 1 s, three times, then dark                  |
| Muted or silent | Red markers                    | The same markers in `#ff0800`                                |

The breathing and pulse follow the frame's Sentinel halo keyframes, eased between them; the arc follows its scanning pupil, one LED per step. The top half is the half between the two microphone markers (LEDs 9 to 3 through 0), opposite the speaker marker.

It also:

- adds the `set_visor_palette` API action, taking `accent`, `warning`, `danger` and `info` as `[red, green, blue]` lists of 0 to 255, kept in globals that survive restarts (One Dark until Visor sends a palette). `warning` and `info` are stored for later effects; nothing draws them yet;
- keeps two colors the same in every theme, as substitutions: muted in plain red (`visor_muted_color`, `#ff0800`) and speaking in Sentinel's outer ring color (`visor_speaking_color`, `#286558`);
- sets the ESPHome project to `Nabu Casa.Home Assistant Voice PE`, version `26.9.0-visor.2`, so Home Assistant still lists it as a Voice PE and Visor finds its ring;
- builds the `voice_kit` component from the same release, where the official YAML follows its `dev` branch.

Everything else is the official firmware's: timers (their mute markers stay red), volume, the headphone jack ripples, the center button, Improv, the not-ready and no-connection twinkles, and factory reset. It has no Nabu Casa update entity, so Home Assistant won't offer to replace it with the official build.

## Install it

The Voice PE must be adopted into Home Assistant's ESPHome Device Builder add-on first.

1. In the Device Builder, find the Voice PE under Discovered and choose **Take control**. Name it and install the YAML it offers; it is the official firmware, built by your Device Builder.
2. Choose **Edit** on the device. Note its `name`, `friendly_name` and `api` `encryption` `key`.
3. Replace the whole file with `visor-voice-pe.yaml`. Under `substitutions`, put back your `name` and `friendly_name`, and set `api_encryption_key` to the key you noted. The file reads Wi-Fi from the Device Builder's `wifi_ssid` and `wifi_password` secrets, as the generated YAML does.
4. Choose **Install**, then **Wirelessly**. The first build downloads the ESP-IDF toolchain and takes a while.

Validation fails with `REPLACEME` until the name and key are filled in, so the placeholders can't be flashed by mistake.

## Go back to the official firmware

- **Keep your Device Builder build:** replace the YAML with the one step 1 made, whose `packages:` points at `github://esphome/home-assistant-voice-pe/home-assistant-voice.yaml`, and install it wirelessly.
- **Factory build with Nabu Casa's updates:** flash it over USB from the [Voice PE web installer](https://esphome.github.io/home-assistant-voice-pe/).

## Maintainers

### Updating the upstream pin

The release is pinned in three places in `visor-voice-pe.yaml`: the header comment (tag and commit), the `packages:` line (`@26.9.0`) and the `voice_kit` `external_components` source (`ref: 26.9.0`). The project `version` follows it (`<release>-visor.<n>`).

1. Pick the new release tag on [esphome/home-assistant-voice-pe](https://github.com/esphome/home-assistant-voice-pe/tags) and read its `home-assistant-voice.yaml` diff since the current tag.
2. Check what Visor relies on still exists under the same ids and names: the `voice_assistant_leds` and `led_ring` lights, the six phase scripts this file extends (`control_leds_voice_assistant_*_phase` for waiting, listening, thinking, replying and error, and `control_leds_muted_or_silent`), `master_mute_switch`, `external_media_player`, and the brightness rule in those scripts. Port any change to the official Muted or Silent effect into Visor Muted or Silent.
3. Check `esphome: min_version` and validate with a current ESPHome, in a scratch folder so the build cache stays out of the repository:

   ```sh
   mkdir -p /tmp/voice-pe && cp visor-voice-pe.yaml /tmp/voice-pe/ && cd /tmp/voice-pe
   printf 'wifi_ssid: test\nwifi_password: test-password\n' > secrets.yaml
   esphome -s name voice-pe-test -s api_encryption_key "$(openssl rand -base64 32)" config visor-voice-pe.yaml
   esphome -s name voice-pe-test -s api_encryption_key "$(openssl rand -base64 32)" compile visor-voice-pe.yaml
   ```

4. Update the three pins and the version.

### How the overrides work

ESPHome merges packages key by key; lists of items with an `id` merge by id through `!extend`, and other lists are concatenated.

- The new effects are appended to `voice_assistant_leds` with `!extend`. The official effects can't be edited in place, since effects have no ids.
- Each phase script is extended with `then:` written as a single action mapping rather than a list. Merging a mapping onto a list replaces it, so the official action is dropped instead of running before Visor's.
- `external_components` has no ids, so the pinned `voice_kit` source is appended after the official one. ESPHome puts each later source first when it looks components up, so the pinned one is built.
- The official sound files still come from upstream's `dev` branch through its substitutions; they rarely change.
