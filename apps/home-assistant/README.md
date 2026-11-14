# Visor for Home Assistant

What installs into Home Assistant rather than running in Visor. Visor's own side, the voice route and the Voice PE ring sync, lives in `apps/app/src/server/home-assistant`.

- `custom_components/visor`: the Visor integration, a conversation agent that hands Home Assistant's voice assistants to Visor and speaks its replies.
- `esphome/`: Visor's firmware for the Home Assistant Voice Preview Edition. See [its README](esphome/README.md).
- `wakeword/`: the "Hey Visor" wake word model the Voice PE runs on the device, and the recipe that trains it. See [its README](wakeword/README.md).

## The integration

It pairs with a setup code from Visor's Bot, Connectors, Home Assistant, **Set up voice**. The code holds Visor's LAN address, a voice key and the SHA-256 fingerprint of Visor's certificate, which the integration pins instead of trusting a CA. Visor keeps only the key's hash. Keys start `vsv_`; the integration refuses a setup code whose key doesn't, and Visor checks a key by its hash alone, so keys made before the prefix changed keep working.

### Install or update it

From the repository root, give the Home Assistant config folder, the one holding `configuration.yaml`:

```sh
bun run home-assistant:copy -- /path/to/config
bun run home-assistant:copy -- user@host:/path/to/config
```

A local path is copied directly. `host:path` goes over SSH: it checks `configuration.yaml` is there, clears the old `custom_components/visor`, and sends the new one with `scp`. Either way only `custom_components/visor` changes. Restart Home Assistant afterwards. The first time, add the integration in Settings, Devices & services and paste the setup code.

Without a checkout, copy `custom_components/visor` into Home Assistant's `custom_components` folder by hand.

### Checks

```sh
bun run home-assistant:check      # every Python file parses, the JSON loads, and strings.json matches translations/en.json
bun run home-assistant:typecheck  # the copy script
bun test apps/home-assistant/     # from the repository root
```

The `brand/` icons are Sentinel, written by `bun run brand:build` from `packages/brand` (`bun run brand:check` checks them).
