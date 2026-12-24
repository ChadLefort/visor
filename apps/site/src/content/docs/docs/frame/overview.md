---
title: Wall frame
description: Turn an Android photo frame into a wall dashboard for Visor, and set it up and pair it.
---

Visor's wall frame app runs on rooted Android photo frames unlocked with Wes Bos's [photo frame dashboard](https://github.com/wesbos/photo-frame-dashboard) method ([video](https://youtu.be/ZLycoUMltNI)).

We use the **AiMOR PF1007L**, a 10.1-inch frame running Android 6.0.1 on an Allwinner A33. [This Amazon listing](https://www.amazon.com/dp/B0GHR65YYX) ships it, though hardware revisions vary, so verify `PF1007L` under Settings, About first. Follow Wes Bos's [PF1007L start-here guide](https://github.com/wesbos/photo-frame-dashboard/blob/main/docs/pf1007l-start-here.md) (including its stock-app warning before going online), then [install](#install-the-app) and [pair](#pair-a-frame) below.

![The wall frame idle: a black forest cake with cherries, cream swirls and one lit candle, the clock at the bottom left, the weather now at the top right and the day's events under it, with Cake, as promised at 11:00](../../../../assets/screenshots/frame-photos.webp)

While idle, the frame shows [Immich](/docs/connect/immich/) photos with the clock, weather and upcoming events. Tap to open tabs for Today, Calendar, [Home Assistant](/docs/connect/home-assistant/) devices, Weather and custom tabs like [Beszel](/docs/connect/beszel/) servers. Active Home Assistant voice satellites display live transcripts and replies. After idle timeout it returns to photos, switching to a dim clock at night. The frame draws the theme picked in the web app's Settings, Appearance. A theme picked in the Mac or iPhone app changes only that device.

| Page                                             | What it covers                                                                       |
| ------------------------------------------------ | ------------------------------------------------------------------------------------ |
| [Photos](/docs/frame/photos/)                    | Recent photos or an album, their order and how each photo fits                       |
| [Quick controls](/docs/frame/quick-controls/)    | Brightness, Stay awake, the photo source and Reload on the frame                     |
| [Screens and cards](/docs/frame/screens/)        | Tabs, pages, cards and the Screens editor                                            |
| [Today](/docs/frame/today/)                      | Needs you, events, todos, Working, the calendar and the weather, and what a tap does |
| [Home devices](/docs/frame/home/)                | Lights, covers, locks, fans, sensors, speakers and vacuums                           |
| [Cameras and the doorbell](/docs/frame/cameras/) | Live video, and the doorbell filling the frame                                       |
| [Voice](/docs/frame/voice/)                      | Visor and the reply while a voice satellite talks to Visor                           |
| [Servers](/docs/frame/servers/)                  | Beszel's systems and busiest containers as cards                                     |
| [Night](/docs/frame/night/)                      | The dim clock between the night hours                                                |

## Open it in a browser

Open `/frame/` on Visor's address in any signed-in browser, or choose **Open the dashboard** in Settings, Frame. Browsers use your Visor session and need no pairing.

## Before you start

- **[Share on this network](/docs/settings/instances/#share-on-this-network) enabled.** Android 6 cannot resolve `.local` hostnames, so the frame connects by IP and pins Visor's own certificate.
- **`adb` access** over USB with USB debugging enabled, or over the network via `adb connect <frame-ip>:5555`.
- **Optional connectors.** [Home Assistant](/docs/connect/home-assistant/) (devices, weather, cameras, voice), [Immich](/docs/connect/immich/) (photos) and [Beszel](/docs/connect/beszel/) (servers). See [Tokens and keys](/docs/connect/tokens/).

## Install the app

Download `Visor-Frame-<version>.apk` and its `.sha256` file from the [latest release](https://github.com/ChadLefort/visor/releases/latest), verify the checksum and install:

```sh
sha256sum -c Visor-Frame-<version>.apk.sha256
adb install -r Visor-Frame-<version>.apk
```

`-r` upgrades in place while keeping your pairing. Android requires matching signing keys for upgrades. To switch between release APKs and self-built APKs, run `adb uninstall com.visor.frame` first and pair again.

To build from a checkout (requires JDK 17 and the Android SDK), run `bun run --cwd apps/frame build:apk`, which outputs `apps/frame/android/build/visor-frame.apk`. See `apps/frame/android/README.md`.

## Pair a frame

1. Open **Settings, Frame** and choose **Pair a frame** to generate a setup command and code.
2. Run the command on a computer connected via `adb`:

   ```sh
   adb shell am start -n com.visor.frame/.Setup --es setup <code>
   ```

3. The frame connects and appears under **Where it shows** (named **Wall frame**, **Wall frame 2**, etc.) with its model and pairing date.

Each setup code works once and expires after 10 minutes. It embeds Visor's address, the fingerprints for Visor's certificate and [certificate authority](/docs/settings/instances/#certificates), and the one-time exchange token. Once paired, the frame fetches and trusts Visor's CA so certificate renewals keep working (shown as **trusts Visor's authority** vs **trusts one certificate**; older frames upgrade automatically on reconnect once updated). The frame's scoped cookie cannot access the rest of Visor, and Visor stores only its hash. Up to eight frames can pair.

## Settings, Frame

![Settings, Frame in the web app: On the wall now previews the Home tab, and Where it shows lists the Wall frame online showing Home, the Relaxation Vault frame offline, any signed-in browser, the Observation Deck Voice satellite and Brightness under them](../../../../assets/screenshots/settings-frame.webp)

Settings, Frame shows a live **On the wall now** preview beside **Where it shows**. That list has each paired frame's online state, current view, model and app version, with a rename button and a **...** menu. It also has signed-in browsers, with **Copy link**, and Home Assistant voice satellites. Below are [Brightness](/docs/frame/quick-controls/#brightness-in-settings), [Photos](/docs/frame/photos/), [Screens](/docs/frame/screens/), [Night](/docs/frame/night/) and [Frame app](#update-the-app-from-visor).

Changes save immediately, push live to every frame, and offer a brief **Undo**.

The iPhone app's list leaves out voice satellites and keeps **Rename**, **Send app update** and **Revoke** in each frame's **...** menu. It can't add an APK or reinstall the version a frame already runs. Its [screens editor](/docs/frame/screens/#on-the-iphone) differs too.

## Revoke a frame

Under **Where it shows**, open a frame's **...** menu, choose **Revoke…** and confirm. The frame disconnects immediately and requires a new setup code to reconnect.

## Update the app from Visor

![The Frame app card in the web app's Settings, Frame: the APK Visor holds with its version, build and signing key, the Wall frame waiting for a tap on Install, and the Relaxation Vault frame offline with its Update button off](../../../../assets/screenshots/settings-frame-app.webp)

Once a frame runs an update-capable build (installed once via `adb install -r` as in [Install the app](#install-the-app)), Visor can push future APKs over the network:

1. In **Settings, Frame**, under **Frame app**, choose **Add the APK** (**Replace the APK** once Visor holds one) and select `Visor-Frame-<version>.apk`. Visor verifies the package and signing key.
2. Choose **Update** beside a paired frame. The button includes the frame's name, such as **Update Wall frame**.
3. The frame downloads the APK over its pinned connection, verifies the hash and signing key, and hands it to Android.
4. Tap **Install** on the frame. The app restarts automatically.

**Update** stays disabled if the signing key differs, the APK is older, the frame is offline, or the frame's build predates OTA updates. When the frame already runs the version Visor holds, turn on **Reinstall this version** to push it again. Downgrading requires `adb install -r -d` over USB. Only native paired frames can install updates, not browser sessions.

### Allow installs on the frame

Android 6 requires **Unknown sources** under Settings, Security. If disabled, tap **Open Android settings** on the frame's card, enable it, then click **Update** again.

### Update without a tap

Make Visor's frame app the Android _device owner_ once over USB to install updates silently:

```sh
adb shell dpm set-device-owner com.visor.frame/.FrameAdmin
```

This requires a single-user frame with no Google accounts and no existing device owner. While set, Android blocks uninstalling the app and disables Android 6 backup. To remove device owner status, run `adb shell am start -n com.visor.frame/.Setup --ez owner false`.

## When it fails

| Problem                                        | What to do                                                                                        |
| ---------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| **Pair a frame** asks to share on this network | Enable Share on this network in Settings, Instances, then retry.                                  |
| Frame asks to pair again                       | The frame was revoked or the setup code expired. Generate a new code (or sign in, for a browser). |
| Frame data looks stale                         | Check that Visor is running and Share on this network is enabled.                                 |
| `adb install` signature mismatch               | Uninstall with `adb uninstall com.visor.frame`, install again, then re-pair.                      |
| No photos                                      | Connect Immich and choose Recent photos or an album under Photos.                                 |
| Empty Home tab                                 | Connect Home Assistant and add devices in **Edit screens**.                                       |
| **Update** reports unknown build               | Install an update-capable native APK once via USB.                                                |
| Unknown sources disabled                       | Enable Unknown sources in the frame's Settings, Security, then retry **Update**.                  |
| Update cancelled                               | Someone tapped Cancel on Android's installer. Click **Update** again and tap **Install**.         |
