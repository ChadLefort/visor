# Visor frame app

Native Android app for Visor's wall photo frame. It displays crossfading photos with time, weather, upcoming items, and alerts, dims to a night clock, opens its tabs on tap (Today, Calendar, Home, and Weather by default), and renders the mascot during Home Assistant voice phases. The owner menu can switch to the **web version**, which loads `<origin>/frame/` in a WebView against the same stream (`packages/frame-shared/src/wire/frame.ts`).

The app supports Android 6 (API 23) and later and targets API 28. It uses Kotlin with Android Views and Canvas only (no Jetpack Compose or AndroidX in production code; instrumented tests use the AndroidX test runner). OkHttp, its SSE module and Nayuki's QR code generator are the only runtime dependencies.

## Security and runtime behavior

- **Certificate pinning and CA trust.** Setup codes carry SHA-256 fingerprints for Visor's LAN certificate and CA. Once connected, the app fetches `/api/frame/authorities`: the CAs (group CA when linked, then Visor's own) and the SHA-256 of the server key every Visor cert for its origin is for. It stores them if the code's CA matches (legacy frames accept the first fetch) and at least one key is named. `Trust.kt` trusts the pinned cert, and a cert one of those CAs signed for a listed key, without checking dates (so clock resets after power loss still connect). Visor keeps that key through renewals, renames and linking, so those need no new setup code, while another cert from the same CA, like a removed group member's, is refused. A frame that kept CAs before Visor named keys trusts them as before until its next fetch. The app refreshes both on launch and every six hours, sending `x-visor-frame-ca`, and uses OkHttp's disk cache for photos.
- **No hostname verification.** Android 6 cannot resolve `.local` names, so the frame connects by IP while Visor certs only list `visor-<name>.local` (Bun rejects IPs under CA name constraints). The app skips hostname checks; the CA's signature and the listed key stand in for them.
- **Origin lock.** Native requests reject cross-origin URLs and never follow redirects; WebView blocks cross-origin navigation and requests. Plain HTTP is allowed only for `127.0.0.1` and `localhost` during development. No JS bridge, file access, or pop-up windows exist.
- **ADB-only setup.** Pairing, URL changes, remote debugging, Home toggle, and web-mode switches go through `.Setup`, protected by `android.permission.DUMP` (held by `adb shell`, unavailable to normal apps). Launcher and Home activities ignore extras.
- **Reconnects.** SSE reconnects with exponential backoff (1 s to 60 s) and treats 70 s of silence after a ping as dead. While offline, the frame shows cached data with its age. HTTP 401 opens the pair screen; untrusted certificates show "Visor's certificate changed" with a **Try again** action.
- **Idle efficiency.** Idle mode runs only the photo timer and minute clock, reusing two screen-sized bitmaps with hardware-layer fades (500 ms back to idle, 180 ms to dashboard, 2.5 s fallback). Optional card blur (`panelBlur`) computes a quarter-size three-pass box blur off the main thread (`PhotoBlur`) under `panelOpacity` panels. Night mode stops photos and applies night backlight; leaving the foreground closes the stream.

## What the owner sets

Live `layout` updates from Settings, Frame arrange tabs and idle cards on a 16x10 grid of 80 px cells (header in row 0). Cards adapt to their cell size, growing typography and visuals within bounds while dropping optional elements before overflowing. Body text stays at least 16 px, touch targets stay at least 48 px, and only names truncate with `...`.

- **Card layouts.** Thermostats scale from a numeric readout to a stepped row (>=6 wide) to a Canvas three-quarter dial (>=5x4, with minus/plus placed inside, beside, or below the ring). Numeric sensors add a `history` graph at >=5 wide; weather cards expand from sky and condition to full details; lists show as many rows as fit; area chips filter a tab; camera slots host live views while visible.
- **Lights.** Dimmable lights under 4 cells tall show a horizontal slider (throttled to 250 ms plus release, icon toggles power); >=4 tall show a vertical bar. Sliders mark five configurable `steps` (default `10, 30, 50, 75, 100`) that snap on tap or within 3% on drag, and render step buttons at >=4x3.
- **Quick controls and state.** The header button opens `ui/QuickSheet.kt` for brightness, Stay awake, night clock, photo source/order, local pause, and Reload. Every request sends `x-visor-frame-app`, and settled screen changes post to `POST /api/frame/showing` (`idle`, `night`, tab ID, or `voice`). The dashboard returns to idle after `idleAfter` seconds (default 60, `0` disables) or at night hours.
- **Shared definitions.** Custom card `title`/`icon` and tab `icon` override defaults. `tools/generate.ts` generates icons, weather data, layout defaults, calendar kinds and views, API paths, server text units and thresholds, the timings and limits both frames share (`packages/frame-shared/src/wire/frame.ts`, `apps/frame/src/home/covers.ts`), and the words both frame clients show (`apps/frame/src/ui/copy.ts`). `tools/test-resources.ts` writes what the JVM tests read: the shared test cases and the web frame's fixture sections. Kotlin checks each fixture listed in `packages/shared/shared-fixtures.json` whose rule it ports by importing it in `tools/test-resources.ts`, which a test in `tooling/test-lanes` enforces.
- **Photos.** Photos fill the screen only when cropping stays under 10% (unless fill mode is set), otherwise they fit whole. Consecutive portrait photos pair on one slide. Horizontal swipes change slides, a tap opens the dashboard, and a two-finger hold opens the owner menu.

## Build

Requires JDK 17 and the Android SDK command-line tools (`build-tools;36.0.0` and `platforms;android-34`). Gradle uses the wrapper, and Bun runs code generation before compiling.

```sh
brew install --cask android-commandlinetools
sdkmanager --sdk_root="$ANDROID_HOME" "build-tools;36.0.0" "platforms;android-34"
bun run --cwd apps/frame build:apk
```

This runs JVM tests and writes `apps/frame/android/build/visor-frame.apk` (git-ignored). Inside `apps/frame/android`, run `./gradlew testReleaseUnitTest` for JVM tests or `./gradlew assembleDebug` for a debug APK.

- `tools/generate.ts` (invoked by Gradle; requires `bun` on `PATH` or `-Pbun=<path>`) generates the mascot pixels and One Dark colors into `build/generated/visor`, and `tools/test-resources.ts` the test cases into `build/generated/visor-test`.
- `src/main/assets/fonts/` holds Latin-subset static TTFs (Roboto 300-600, JetBrains Mono 400-500). Rerun `bun run --cwd apps/frame fonts:android` (requires `uvx`) when app fonts change.
- `bun run brand:build` updates the mascot launcher icons in `res/mipmap-*` from `packages/brand`.

Without release signing variables, Gradle signs with `~/.android`'s debug keystore; keep the same machine or keystore so Android permits in-place updates (including upgrades from the legacy Java kiosk). For release signing, bump `VERSION_CODE` on every update:

```sh
VISOR_FRAME_KEYSTORE=~/keys/visor-frame.jks VISOR_FRAME_KEYSTORE_PASS=... VISOR_FRAME_KEY_ALIAS=frame \
  VERSION_CODE=2 bun run --cwd apps/frame build:apk
```

## Install and pair

Connect the frame via USB or `adb connect <frame-ip>:5555` and install:

```sh
adb install -r apps/frame/android/build/visor-frame.apk
```

Create a single-use setup code (valid 10 minutes) with **Pair a frame** in Visor's **Settings, Frame** and run:

```sh
adb shell am start -n com.visor.frame/.Setup --es setup <code>
```

The app saves Visor's URL and certificate fingerprints, pairs via `/api/frame/pair`, and stores the frame cookie without a local expiry (preventing premature expiry if the clock is wrong at boot; HTTP 401 invalidates it). Unsent codes retry once Wi-Fi comes up, rejected codes show "This setup code didn't work", and replayed Recents intents are ignored. Web mode pairs in the page itself.

To point an existing frame at a new URL with the same certificate:

```sh
adb shell am start -n com.visor.frame/.Setup --es url https://192.0.2.30:8443
```

Because cookies are origin-scoped, generate a new setup code when prompted. Renewed certs from a trusted CA for Visor's listed key need no action; any other cert requires a new setup code.

## Updates from Visor

Once a frame runs an update-capable build (installed once with `adb install`), Settings, Frame pushes APKs over the stream. Upload an APK in Settings or POST raw APK bytes to `POST /api/frame-settings/app` with an authenticated session and `Origin` header. Visor inspects package ID, version code, and signing certificate directly (`apps/app/src/server/frame/apk.ts`) and accepts only `com.visor.frame`.

- **Version advertisement.** Requests include `x-visor-frame-build`, `x-visor-frame-signer` (signing cert SHA-256), and `x-visor-frame-app`. Settings offers an update only for a matching signer with a higher version code (or equal for reinstall).
- **Download and verification.** Visor pushes an `update` event (`FrameUpdatePush`) with version, size, and SHA-256. `update/Update.kt` streams `GET /api/frame/update/apk` over the pinned client to `cache/update/frame.apk.part`, verifies size and hash, fsyncs, and renames; partial files are deleted on failure or boot.
- **Pre-install checks.** `PackageManager.getPackageArchiveInfo` verifies package `com.visor.frame`, exact signing certificate match, expected version code, and non-downgrade before writing into a `PackageInstaller` session and deleting the cached file.
- **Installation.** On Android 6, non-device-owner installs require **Unknown sources** (Settings, Security) and an interactive tap on Android's installer UI. Device owners install silently without prompts. Downgrades require `adb install -d`, and root/`su` is never used.
- **Restart and reporting.** After replacement, `MY_PACKAGE_REPLACED` triggers `BootReceiver` to relaunch the frame. The app reports `downloading`, `downloaded`, `waiting`, `installing`, `blocked`, or `failed` to `POST /api/frame/update`. Switch back to native mode to update a frame running web mode.

To enable silent updates, set the app as device owner once over USB (requires Android 6 with one user, no accounts, and no existing device owner; disables Android 6 backup and blocks uninstall until cleared):

```sh
adb shell dpm set-device-owner com.visor.frame/.FrameAdmin
```

`FrameAdmin` requests no policies. To clear device owner status:

```sh
adb shell am start -n com.visor.frame/.Setup --ez owner false
```

## Start at boot

Paired frames auto-launch at boot on Android 6 through 9. On Android 10 and later (or to recover from the Home button and crashes on any version), enable and select the app as the Home launcher:

```sh
adb shell am start -n com.visor.frame/.Setup --ez home true
adb shell am start -a android.intent.action.MAIN -c android.intent.category.HOME
```

Pick **Visor frame** and **Always** (on newer Android versions, `adb shell cmd package set-home-activity com.visor.frame/.Home` also works). Keep another launcher installed. To undo, switch Home apps in Settings and run the first command with `--ez home false`.

## Owner menu

Hold two fingers still on the screen for 1.5 seconds, at least one inch apart:

- **Reload.** Reconnects to Visor (or reloads the web page) and resets retry backoff.
- **Use web version / Use native version.** Persists the mode toggle across restarts and hands the session cookie across without re-pairing.
- **Android settings.** Opens system Settings for Wi-Fi and device configuration.
- **Forget pairing.** Confirms, then clears URL, pin, cookie, and WebView storage. Remove the frame in Visor's Settings, Frame as well.

## Logs and debugging

Logs use the `VisorFrame` tag and record Visor's origin without logging setup codes, cookies, or section payloads:

```sh
adb logcat -s VisorFrame chromium
```

Enable WebView remote debugging for a single launch (later launches without the flag turn it off), then open `chrome://inspect`:

```sh
adb shell am start -n com.visor.frame/.Setup --ez debug true
```

Close DevTools when measuring performance on 1 GB hardware. To toggle web mode from adb without the two-finger gesture:

```sh
adb shell am start -n com.visor.frame/.Setup --ez web true
adb shell am start -n com.visor.frame/.Setup --ez web false
```

## Tests

### JVM tests

`./gradlew testReleaseUnitTest` tests setup codes, pinning, origin locking, stream parsing, QR encoding (`today/qr-cases.ts`), speaker rules (`home/media-cases.ts`), fan and cover rules (`home/device-cases.ts`), vacuum and upkeep wording, rain hints, weather readings, the week's bar and sensor graph scales (`home/vacuum-text.ts`, `weather/hours.ts` and `home/sensor-graph.ts`), SSE reconnects, cookies, API calls, formatting, night hours, weather wording, entity states, motion rules, voice gating, optimistic updates, derived theme colors, and the mascot pixels. The files named here are in `apps/frame/src`.

### Emulator tests

Install the emulator image with `sdkmanager emulator platform-tools "system-images;android-23;google_apis;arm64-v8a"`. Every script pins `ANDROID_SERIAL=emulator-5584` and verifies it targets an emulator so physical frames are never touched.

`tools/device-test.sh` boots a 1280x800, 160 dpi, 1 GB Android 6 arm64 emulator (`tools/emulator.sh`), runs `tools/fake-visor.fixture.ts` over `adb reverse` (enforcing `Origin` checks, touching no live services), and executes instrumented tests:

- `ContactSheetTest` checks all card types from 3x2 to 16x9 across scales for overlap, overflow, clipping, and >=48 px targets, saving sheets to `build/contact-sheets`.
- `MarkdownSheetTest` verifies every kind of reply block and link QR modals across scales, plus layout timing for the heaviest reply.
- `QuickControlsTest` and UI tests cover light sliders and steps, pairing, idle transitions, light toggles and rollbacks, lock confirmation, voice phases, themes, Weather, Today details (including `chat-link-qr.png` under `/sdcard/Download/visor-today-details`), night dimming, docked voice UI, reconnects, and web-mode switching.

### Update tests

`AppUpdateTest` verifies build/signer headers, rejection of mismatched signers/packages/hashes/versions, Unknown sources handling, install prompt cancellation, and `MY_PACKAGE_REPLACED` recovery without overwriting the test app. `tools/update-test.sh` runs a full v1-to-v2 install, pair, push, tap, relaunch, and reconnect cycle on the emulator. Run one real-device update to verify target hardware.

### Performance budgets

After `./gradlew assembleRelease`, `tools/budgets.sh` measures APK size (budget 8 MB), cold start to first photo (1.5 s), and steady PSS (60 MB), and exits non-zero when one is over or unmeasured. It also reports idle frames and CPU, crossfade and tab-switch frame percentiles (UI and render threads), and screen open timings logged as `Shown <tab or detail> first|again: click, build, bind, layout, draw, total` under `VisorFrame`. The emulator uses SwiftShader by default; pass `EMULATOR_GPU=host tools/emulator.sh start` after `tools/emulator.sh stop` to use Metal.

## Credits

The two-finger menu, immersive mode, Home toggle, and load retry logic are adapted from Home HQ in [wesbos/photo-frame-dashboard](https://github.com/wesbos/photo-frame-dashboard) (MIT, Copyright (c) 2026 Wes Bos; license in `MainActivity.kt`). Icons are from [Lucide](https://lucide.dev) (ISC).
