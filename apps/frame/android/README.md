# Visor frame app

The Android app for Visor's wall frame. By default it draws the frame natively: the album crossfading with the time, weather, what's next and what needs you over it; a dim clock at night; on a tap, the Today, Home and Weather tabs; and Sentinel while a Home Assistant voice satellite listens, thinks and speaks. The owner menu can switch it to the **web version**, one full-screen WebView on Visor's frame page, `<origin>/frame/`. Both talk to the same Visor routes and stream, `packages/shared/src/frame.ts`.

It runs on Android 6 (API 23) and later and targets API 28. Kotlin with Android Views and Canvas only: no Jetpack Compose and no AndroidX in the app (the instrumented tests use AndroidX's test runner). OkHttp with its SSE module is the only library.

- **Pinned certificate and Visor's authority.** The setup code carries the SHA-256 of Visor's LAN certificate and of Visor's certificate authority. Once a connection the pin trusts is up, the app fetches the authorities from the public `/api/frame/authorities`. That's the group's authority while Visor is linked, then Visor's own. The app keeps them if the one the code named is among them. A frame paired before codes named an authority keeps whatever Visor hands it, so it moves to the authority on its next connection with no new code. From then on it trusts the pinned certificate and any server certificate an authority signed (`Trust.kt`), so a renewed certificate, or one Visor issues for a new name, keeps working. Native requests go through a TrustManager that makes that check and no other. The web version and the camera view proceed past a certificate error only for those certificates. Nothing checks dates, so a frame whose clock reset after a power cut still reaches Visor. The app asks again at each start and every six hours, and names the authorities it holds in `x-visor-frame-ca`, which Settings, Frame shows as "trusts Visor's authority". Pinning also lets OkHttp's disk cache keep photos, which the WebView couldn't.
- **No name check.** The frame reaches Visor by address, since Android 6 resolves no `.local` names. Visor's certificates name only `visor-<name>.local`, because Bun refuses an address under the authority's name constraints. So the frame never matches a certificate's names against the address. The cost is that any certificate the authority signed passes for Visor, including another linked instance's from the group's authority, and so would an old certificate whose key leaked, since nothing expires. Both need the authority's key or a key from one of the owner's own instances.
- **Visor only.** Every native request off Visor's origin (scheme, host and port) fails, and redirects aren't followed. In the web version, navigation and requests to another origin are blocked. Plain http works only to `127.0.0.1` and `localhost`, for development. No JavaScript bridge, file access or new windows.
- **Setup from adb only.** Pairing, a new address, remote debugging, the Home toggle and the web version switch are read only through the `.Setup` entry, which needs `android.permission.DUMP`. The adb shell holds it; other apps on the frame can't get it. The launcher and Home entries ignore launch extras.
- **On its own.** The stream reconnects with backoff (a second, doubling to a minute) and, once Visor has pinged, treats 70 seconds of silence as a dead link. While it's down the frame keeps the last good data and says how old it is. A 401 shows the pair screen; a certificate the frame doesn't trust shows "Visor's certificate changed" and waits for **Try again**.
- **Idle is free.** While idle only the photo timer and the minute's clock run. Photos are decoded into two bitmaps exactly the screen's size, reused for every photo, so nothing scales while drawing; a new one fades in as a hardware layer over the old, with no background behind them and the widgets outside the fade. The screen draws nothing between swaps. Under the dashboard only the photo on screen is kept (one screen-sized bitmap, about 4 MB, and its blurred copy), so going back needs no decode: the dashboard stays whole until the photos have their slide up (or none can come, or 2.5 s pass), then the photos, clock and cards fade in over it in 500 ms, taking every tap as they come. The dashboard comes back over the photo the same way, in 180 ms. When the owner blurs the photo behind the idle cards (`panelBlur`; Android 6 has no RenderEffect), each photo gets a copy a quarter its size, blurred off the main thread with three box blurs as it's decoded (`PhotoBlur`), and its layer draws that copy back, filtered, under each card's panel, so the blur crossfades with its photo; the panels themselves are the theme's background at `panelOpacity`. At night the photos stop and the backlight goes to the owner's night level; by day the window takes their day level, or keeps the system's brightness without one. Nothing runs in the background: the stream closes when the app isn't on screen, and the only lock is keeping the screen on.

## What the owner sets

The stream's `layout` section, from Visor's Settings, Frame, applies live. Each tab, and the idle screen, is a 16 by 10 grid of 80 px cells with the header in row 0; every card sits at its cells and picks what to show from its size. A thermostat is a number when small, a row with its steps from 6 wide, and from 5 by 4 a three-quarter dial (drawn with Canvas) whose thumb a finger drags to a new target. A numeric sensor adds its day's graph from the `history` section from 5 wide, and weather now its sky and condition and then its details as it grows. Lists show as many rows as fit. Area chips over a tab show one area's entity cards. Camera cards keep a slot that a camera host fills while the tab shows. The scale multiplies sizes as views are made, so text stays crisp, never under 16 px for body text, and touch targets stay at least 48 px.

Every card lays out from its size in pixels, which the grid tells it before measuring it: big numbers, the dial, graphs and icons grow with the card between a least and a most, and what doesn't fit steps aside (a list's last rows, a row's extra words, a thermostat's footer) rather than overlapping or being cut off. Only names may end in "…". The dial's minus and plus sit in its ring's open bottom when they fit clear of the reading, else beside it, else under it.

A dimmable light below 4 high has a slider across its card: a drag sets the brightness (sent at most every 250 ms and once on release, one call at a time) without swiping tabs, and the icon turns it on or off. From 4 high it has the tall bar. Each brightness slider, here and on the light's screen, marks the card's five `steps` (10, 30, 50, 75 and 100 unless the owner chose others): a tap near a mark sets exactly that step and a drag snaps to one within 3%. From 3 high and 4 wide, where five fit, the steps are buttons too. The header's Quick controls open the same sheet as the web page's (`ui/QuickSheet.kt`): brightness, Stay awake, the night clock now, the photos' source and order, the pause (kept in the app's preferences) and the frame's info, whose Reload recreates the activity. Each request carries the app's version in `x-visor-frame-app`, and the frame tells Visor what it shows (`POST /api/frame/showing`: `idle`, `night`, a tab's id or `voice`) once each change settles, for Settings, Frame. The dashboard goes back to the photos the layout's `idleAfter` seconds after the last touch (a minute unless the owner chose otherwise, never with 0), and to the night clock when night hours begin. The owner's `title` and `icon` on a card, and `icon` on a tab, stand in for the defaults; the icons, the weather's conditions, colors and skies, the layout's grid, choices and default, the API's paths and the cases the ports of the shared card rules are tested against are generated from `@visor/shared` by `tools/generate.ts`. The stream sections the parsing tests read are the web frame's fixtures, written by `bun run --cwd apps/frame sections`.

Photos fill the screen only when that crops at most a tenth of them either way (or the owner chose fill); otherwise they show whole on the theme's ground. Two portrait photos in a row share the screen as one slide. The album plays in its own order, shuffled or at random, as the photos section says. On the photos, a swipe across goes to the next or the previous slide and a tap opens the dashboard; two fingers held still stay the owner menu's.

## Build

Needs a JDK 17 and the Android SDK command-line tools with build-tools and a platform. Gradle comes from the wrapper; Bun runs a small generator before each compile.

```sh
brew install --cask android-commandlinetools
sdkmanager --sdk_root="$ANDROID_HOME" "build-tools;34.0.0" "platforms;android-34"
bun run --cwd apps/frame build:apk
```

This runs the JVM tests, then writes `apps/frame/android/build/visor-frame.apk`, which Git ignores. Inside `apps/frame/android`, `./gradlew testReleaseUnitTest` runs only the JVM tests and `./gradlew assembleDebug` builds a debug APK.

- `tools/generate.ts` (run by Gradle, so `bun` must be on PATH, or pass `-Pbun=<path>`) writes Sentinel's pixels from `@visor/brand` and One Dark's colors from the design system as Kotlin, into `build/generated/visor`.
- The fonts in `src/main/assets/fonts/` are Roboto 300 to 600 and JetBrains Mono 400 and 500, cut to Latin as static TTFs from the app's own fonts. Rerun `bun run --cwd apps/frame fonts:android` (it needs `uvx`) when those change.
- The launcher icon is Sentinel, written into `res/mipmap-*` by `bun run brand:build` from `packages/brand`.

Without a release keystore the APK is signed with the debug keystore in `~/.android`, so keep using the same machine or keystore for updates: Android won't install an update signed with another key. For a release key:

```sh
VISOR_FRAME_KEYSTORE=~/keys/visor-frame.jks VISOR_FRAME_KEYSTORE_PASS=... VISOR_FRAME_KEY_ALIAS=frame \
  VERSION_CODE=2 bun run --cwd apps/frame build:apk
```

Raise `VERSION_CODE` for every update you install over an older one. The Java kiosk this replaces signed with the same debug keystore, so an install over it keeps the pairing.

## Install and pair

With the frame on USB or `adb connect <frame-ip>:5555`:

```sh
adb install -r apps/frame/android/build/visor-frame.apk
```

In Visor, open **Settings, Frame** and make a setup code. It holds for 10 minutes and works once. Run the command Visor shows:

```sh
adb shell am start -n com.visor.frame/.Setup --es setup <code>
```

The app saves Visor's address and the fingerprints, then posts the code to `/api/frame/pair` itself and keeps the frame's cookie in its private storage, with no expiry of its own: a frame whose clock was wrong at boot would otherwise lose it once the clock is set. Visor's 401 says when it's no longer good. Wi-Fi often comes up after the app at boot, so a code that never reached Visor is tried again; one Visor refused shows "This setup code didn't work". A setup that Android replays (from Recents, or when it restores the app after ending its process) is ignored, so a used code never pairs again. In the web version the page does the pairing, as the kiosk did.

If Visor moves to another address with the same certificate, point the frame at it; the pin stays:

```sh
adb shell am start -n com.visor.frame/.Setup --es url https://192.0.2.30:8443
```

The frame's cookie belongs to the old address, so make a new setup code when the frame asks to pair again. A new certificate from an authority the frame holds needs nothing. Any other certificate needs a new setup code; until then the frame says "Visor's certificate changed".

## Updates from Visor

Once a frame runs a build with updates, Visor's Settings, Frame sends it the next one over the stream, with no cable; that first build still goes on with `adb install` once. The owner gives Visor the APK there, or a build machine posts it to the same route with the owner's session: the APK's bytes as the body of `POST /api/frame-settings/app`, with an `Origin` naming Visor. Visor reads the package, version code and signing certificate from the file itself (`apps/app/src/server/frame/apk.ts`) and keeps only `com.visor.frame`.

- **What the frame says.** Every request carries the app's version code in `x-visor-frame-build` and the SHA-256 of its signing certificate in `x-visor-frame-signer`, beside `x-visor-frame-app`. Settings, Frame offers an update only when Visor's APK is signed by that certificate and its version code is higher, or the same when the owner asks to reinstall: Android refuses anything else.
- **The event.** Visor sends that frame alone an `update` event on its stream, with the version, size and SHA-256 (`FrameUpdatePushSchema`); the app makes its updater and card only then. It downloads `GET /api/frame/update/apk`, which answers only a paired frame's cookie, over the pinned client, streaming into `cache/update/frame.apk.part`, which it renames only when the size and hash match and the file is synced (`update/Update.kt`). Anything else, a cut connection or a power cut included, leaves no APK; the next update, a boot or the next install deletes what's left.
- **The checks.** Before Android sees it, the frame reads the file with `PackageManager.getPackageArchiveInfo` and refuses it unless it's `com.visor.frame`, signed by exactly the installed app's certificates, the announced version code, and newer (or the same, for a reinstall). Then it writes the file into a `PackageInstaller` session and deletes its own copy, so no other app can read or swap it.
- **The install.** Android 6 lets an app that isn't a system app or the device owner install through a session only with the owner's tap on Android's own screen, and only while Unknown sources (Settings, Security) is on, as for the `ACTION_INSTALL_PACKAGE` intent, which on Android 6 takes only a `file:` URI another app can read. So the frame checks Unknown sources first: off, its card says where to turn it on and offers Android settings. On, it commits the session; Android answers with its install screen, which the frame opens over itself, and the card says to tap Install. If the app is the device owner, the session installs with no screen. Android never installs a lower version code from an app (that takes `adb install -d`), and nothing here uses root or `su`.
- **Coming back.** Android ends the app it replaces. `MY_PACKAGE_REPLACED`, sent only to the new app, reaches `BootReceiver`, which opens the frame again, as boot does, when it's paired.
- **What Visor sees.** The frame reports `downloading`, `downloaded`, `waiting`, `installing`, `blocked` or `failed` with the reason at `POST /api/frame/update`; Visor marks it updated when the frame reconnects with the new version code. The web version has no part in it: switch a frame to the native version to update it.

To install updates with no tap, make the app the device owner, once, over USB:

```sh
adb shell dpm set-device-owner com.visor.frame/.FrameAdmin
```

`FrameAdmin` asks for no policies. Android 6 allows this only on a frame with one user and no accounts, and only if no other app is the device owner already. A device owner can't be uninstalled until it gives that up, and Android 6 turns off its backup service when one is set. To undo it:

```sh
adb shell am start -n com.visor.frame/.Setup --ez owner false
```

## Start at boot

Once paired, the app opens itself when the frame finishes booting, on Android 6 to 9. Android 10 and later don't let an app open a screen from the background, so there make it the Home app. Making it the Home app also brings it back after the Home button or a crash, on any version. Turn on its Home entry and pick it:

```sh
adb shell am start -n com.visor.frame/.Setup --ez home true
adb shell am start -a android.intent.action.MAIN -c android.intent.category.HOME
```

Tap **Visor frame** and **Always** on the frame. Android 6 has no `cmd package set-home-activity`; on newer frames that have it, `adb shell cmd package set-home-activity com.visor.frame/.Home` does the same. Keep another launcher installed. To undo, pick another Home app in Settings, then run the first command with `--ez home false`.

## Owner menu

Hold two fingers still on the screen for 1.5 seconds, at least an inch apart (some panels read closer fingers as one touch). The menu offers:

- **Reload** reconnects to Visor now (in the web version, opens the frame page again) and starts the retry delay over.
- **Use web version** shows Visor's frame page in a WebView instead of the native screens, with the same pinning and origin lock; **Use native version** switches back. The choice is kept across restarts. Switching hands the frame's cookie across, so neither side needs pairing again.
- **Android settings** opens Settings, for Wi-Fi and the like.
- **Forget pairing** asks first, then clears the address, the pin, the cookie and the page's storage. Remove the frame in Visor's Settings, Frame too.

## Logs and debugging

The app logs under the `VisorFrame` tag. It logs Visor's origin but never the setup or pairing code, the cookie or a section's data.

```sh
adb logcat -s VisorFrame chromium
```

WebView remote debugging (for the web version) is off unless a launch through `.Setup` asks for it, and any later launch without the extra turns it off again:

```sh
adb shell am start -n com.visor.frame/.Setup --ez debug true
```

Then open `chrome://inspect` in Chrome on a computer with the frame on USB (or `adb connect`). Remember the 1 GB frame: DevTools itself costs memory and CPU, so take measurements with it closed.

To switch to the web version or back without the owner menu's two-finger hold (for camera tests, say), launch `.Setup` with `web`; the frame remembers it, as it does the owner menu's choice:

```sh
adb shell am start -n com.visor.frame/.Setup --ez web true
adb shell am start -n com.visor.frame/.Setup --ez web false
```

## Tests

- **JVM:** `./gradlew testReleaseUnitTest` checks setup codes, pinning and the origin lock, every stream section's parsing, the markdown parser (against the web frame's cases in `src/today/markdown-cases.ts`, and hostile replies), the QR encoder (against `src/today/qr-cases.ts`: a reference encoder's codes at every version's limit and the specification's own values), the stream's reconnects against a local server, cookies, the API, formatting, the night hours, the weather's wording, entity states, the motion table, the voice gate, optimistic values, the theme's derived colors (against the web page's values) and Sentinel's pixels (against `@visor/brand`'s).
- **On an emulator:** `tools/device-test.sh` boots an Android 6 arm64 emulator at 1280 by 800, 160 dpi and 1 GB (`tools/emulator.sh`), starts the fake Visor (`tools/fake-visor.fixture.ts`, which wraps the web frame's own fixture server and adds PNG photos and a forecast), reaches it through `adb reverse` and runs the instrumented tests: every card kind at sizes from 3 by 2 to 16 by 9 at each scale (ContactSheetTest, which checks nothing overlaps, spills, is cut short but names or is a tap target under 48 px, and leaves one contact sheet per kind in `build/contact-sheets`), the light slider's throttled drag and its steps, pairing, idle to active and back, a light toggle and its rollback, the lock's question, the voice phases, the theme, Weather, Today's details (an event's and a to-do's card, a chat read only with Talk about it, a linked instance's report under its name and badge in each theme, a reply's markdown and a tapped link's modal with its QR code, captured as `chat-link-qr.png` for a real decoder to read, the full weather, each captured to `/sdcard/Download/visor-today-details`), every markdown case as a reply and the link modal at each scale (MarkdownSheetTest, contact sheets per scale beside the cards', and the heaviest reply's time to lay out), night dimming, the quick controls (QuickControlsTest: the window's backlight by day and at night, Stay awake, the night clock now, the photo choices, the pause and Reload), the docked voice panel's look, reconnecting and the web version switch. It needs the emulator and the image: `sdkmanager emulator platform-tools "system-images;android-23;google_apis;arm64-v8a"`. Nothing reaches a real Visor, Home Assistant or Immich. The fake Visor refuses writes without an `Origin`, as Visor's LAN sharing does. Every script pins `adb` and Gradle's connected tests to the emulator (`ANDROID_SERIAL=emulator-5584`) and checks it's an emulator first, so a real frame plugged into the same Mac is never touched.
- **Updates:** `AppUpdateTest` (instrumented) checks the frame says its build and signer, refuses an APK signed by another key, another app, a file that isn't the announced one and the version it runs, says where to turn on Unknown sources, opens Android's install screen and reports a cancel, and comes back after `MY_PACKAGE_REPLACED`, with the fake Visor serving Visor's test APKs and this build. It never installs over the app under test. `tools/update-test.sh` does: it builds version codes 1 and 2 with the same key, installs and pairs 1, has the fake Visor offer 2, taps Install on Android's screen, and checks 2 is installed, back on screen by itself and reconnected with its new version code. Neither proves the owner's hardware: run an update on the real frame once.
- **Budgets:** after `./gradlew assembleRelease`, `tools/budgets.sh` measures the APK's size, the cold start to the first photo, the steady PSS, frames and CPU while idle between swaps, frames during exactly one crossfade and during tab switches, with their percentiles and the UI thread's and the render thread's share, and how long each tapped screen takes from a cold start, first and again, from the app's own log. A tap that brings a screen logs one line under `VisorFrame`, `Shown <tab or detail> first|again: click, build, bind, layout, draw, total` in milliseconds, naming the screen and nothing it shows. The emulator draws with SwiftShader, a software GPU, unless started with `EMULATOR_GPU=host tools/emulator.sh start` (the Mac's GPU through Metal); stop it first with `tools/emulator.sh stop`.

## Credits

The two-finger menu, immersive mode, Home toggle and retry on a failed load are adapted from the Home HQ kiosk in [wesbos/photo-frame-dashboard](https://github.com/wesbos/photo-frame-dashboard), MIT licensed, Copyright (c) 2026 Wes Bos. The licence is in `MainActivity.kt`. Icons are [Lucide](https://lucide.dev)'s, ISC licensed.
