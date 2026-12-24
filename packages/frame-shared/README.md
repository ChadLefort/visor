# @visor/frame-shared

The wall frame's contract: what Visor's server, web settings, iPhone and Mac apps and the frame's own web and Android clients agree on.

## Run, build and test

```sh
bun test packages/frame-shared/
bun run typecheck
```

## Where it fits

It imports only `@visor/shared` and has no React. Everything here runs in the frame's Chrome 106 WebView, so keep it small and free of Node and Bun APIs. What only the frame draws with lives in `apps/frame/src`.

| Path                 | Contents                                                                                 |
| -------------------- | ---------------------------------------------------------------------------------------- |
| `wire/`              | What the frame reads and sends: its stream, calls, camera, calendar, servers and updates |
| `layout/`            | Tabs, cards, the grid and the layout editor's rules                                      |
| `devices/`           | Words and steps for lights, thermostats, vacuums and readings                            |
| `weather/`, `icons/` | Conditions, colors and the drawn icons                                                   |
