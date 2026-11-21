---
title: Wall frame
description: Turn an Android photo frame into a wall dashboard for Visor, and set it up and pair it.
---

The wall frame started with Wes Bos's [photo frame dashboard](https://github.com/wesbos/photo-frame-dashboard), his guide to getting adb, root and your own apps onto locked-down Android photo frames. His [video](https://youtu.be/ZLycoUMltNI) shows the whole hack. Visor's frame app runs on a frame opened up that way.

**The frame we use** is the AiMOR PF1007L, a 10.1-inch frame with Android 6.0.1 on an Allwinner A33. [This Amazon listing](https://www.amazon.com/dp/B0GHR65YYX) ships it, but it has shipped other boards too, so check for `PF1007L` in the frame's Settings, About before you start. To get adb and root on it and set it up as a kiosk, follow Wes Bos's [PF1007L start-here guide](https://github.com/wesbos/photo-frame-dashboard/blob/main/docs/pf1007l-start-here.md). Read its warning about the stock app before the frame goes online. Then [install the app](#install-the-app) and [pair it](#pair-a-frame) with the steps below.

![The wall frame idle: a black forest cake with cherries, cream swirls and one lit candle, the clock at the bottom left, the weather now at the top right and the day's events under it, with Cake, as promised at 11:00](../../../../assets/screenshots/frame-photos.webp)

While nobody touches it, the frame shows your recent [Immich](/docs/connect/immich/) photos or an album with the clock, the weather and your next events over them. A tap opens its tabs: Today, with what needs you, the day's events, your todos and what's working; Home, with the [Home Assistant](/docs/connect/home-assistant/) devices you pinned; Weather; and any tab you make, like one for your [Beszel](/docs/connect/beszel/) servers. When a Home Assistant voice satellite listens, the frame shows what it heard and Visor's reply. After a minute without a touch it goes back to the photos, and at night it shows a dim clock.

The frame follows the theme you chose in Settings, Appearance, and changes with it.

| Page                                             | What it covers                                                    |
| ------------------------------------------------ | ----------------------------------------------------------------- |
| [Photos](/docs/frame/photos/)                    | Recent photos or an album, their order and how each photo fits    |
| [Quick controls](/docs/frame/quick-controls/)    | Brightness, Stay awake, the photo source and Reload on the frame  |
| [Screens and cards](/docs/frame/screens/)        | Tabs, pages, cards and the Screens editor                         |
| [Today](/docs/frame/today/)                      | Needs you, events, todos and Working, and what a tap does on each |
| [Home devices](/docs/frame/home/)                | Lights, covers, locks, fans, sensors, speakers and vacuums        |
| [Cameras and the doorbell](/docs/frame/cameras/) | Live video, and the doorbell filling the frame                    |
| [Voice](/docs/frame/voice/)                      | Sentinel and the reply while a voice satellite talks to Visor     |
| [Servers](/docs/frame/servers/)                  | Beszel's systems and busiest containers as cards                  |
| [Night](/docs/frame/night/)                      | The dim clock between the night hours                             |

## Open it in a browser

In any browser where you're signed in to Visor, open `/frame/` on Visor's address, or choose **Open the dashboard** in Settings, Frame. It works without pairing for as long as you stay signed in. Pairing is only for kiosk devices like a wall frame, which never sign in.

## Before you start

- **Share on this network on.** The frame reaches Visor over your network by its IP address, since Android 6 can't look up `.local` names. Turn on [Share on this network](/docs/settings/instances/#share-on-this-network) first. The frame trusts only Visor's own certificates, so it doesn't need one from a public CA.
- **adb** on a computer the frame is plugged into over USB, with USB debugging allowed on the frame, or reachable with `adb connect <frame-ip>:5555`.
- Optional: [Home Assistant](/docs/connect/home-assistant/) connected for the Home tab, weather, cameras and voice, [Immich](/docs/connect/immich/) for photos, and [Beszel](/docs/connect/beszel/) for server cards. [Tokens and keys](/docs/connect/tokens/) lists what each one asks for.

## Install the app

Each [release](https://github.com/ChadLefort/visor/releases/latest) has the frame's app beside the Mac app, as `Visor-Frame-<version>.apk` with a `.sha256` file. Download both into one folder, check the APK, then install it on the frame:

```sh
sha256sum -c Visor-Frame-<version>.apk.sha256
adb install -r Visor-Frame-<version>.apk
```

`-r` installs over an older version and keeps its pairing. Android installs an update only over an app signed with the same key. Every release is signed with the frame's release key, so one release updates another. An APK you build yourself is signed with your own key. To switch between the two, uninstall the app first with `adb uninstall com.visor.frame` and pair again.

From a checkout, `bun run --cwd apps/frame build:apk` builds it instead as `apps/frame/android/build/visor-frame.apk`. It needs JDK 17 and the Android SDK. Install that APK the same way. `apps/frame/android/README.md` has the details.

## Pair a frame

1. Open **Settings, Frame** and choose **Pair a frame**. Visor shows a **Setup command** and the **Setup code** in it.
2. Copy the setup command and run it on the computer the frame is plugged into. It looks like this:

   ```sh
   adb shell am start -n com.visor.frame/.Setup --es setup <code>
   ```

3. The app opens Visor's frame and pairs. The frame shows up under **Where it shows** as **Wall frame**, or **Wall frame 2** and on when that's taken, with its maker and model beside the date it paired.

The setup code works once and expires after ten minutes. Make another if it lapses. It holds Visor's address, the fingerprints of its certificate and of Visor's [certificate authority](/docs/settings/instances/#certificates), and the one-time code the frame trades for its own key. The frame then fetches the authority and trusts any certificate it signs, so it keeps working when Visor renews its certificate or issues one for a new network name. **Where it shows** says whether each frame **trusts Visor's authority** or **trusts one certificate**. A frame paired before setup codes named the authority picks it up by itself the next time it connects, once it runs an app version that knows how. The frame keeps that key in a cookie that only reaches the frame's part of Visor. The key can't open the app, change settings or read anything else. Visor keeps only a hash of it. Visor pairs up to eight frames.

## Settings, Frame

![Settings, Frame: On the wall now previews the Home tab, and Where it shows lists the Wall frame online showing Home, the Relaxation Vault frame offline, any signed-in browser, the Observation Deck Voice satellite and Brightness under them](../../../../assets/screenshots/settings-frame.webp)

Settings, Frame starts with **On the wall now**, a preview of what a paired frame shows right now, drawn the way the frame draws it. Beside it, **Where it shows** lists each paired frame with whether it's online, what it shows, its model, its app version and the date it paired. Under the frames it lists any signed-in browser, with **Copy link**, and each Home Assistant voice satellite. Choose the pencil beside a frame's name to rename it. Its **More** menu holds **Revoke**. Under the list, **Brightness** sets the frames' [backlight](/docs/frame/quick-controls/#brightness-in-settings) by day and at night. Under them are [Photos](/docs/frame/photos/), [Screens](/docs/frame/screens/), [Night](/docs/frame/night/) and [Frame app](#update-the-app-from-visor).

Every choice saves as you make it, and the frame changes at once. The latest change offers **Undo** for a few seconds, and the header says whether it saved. A typed time saves when you leave the field, never half typed.

## Revoke a frame

In Settings, Frame, open the frame's **More** menu under **Where it shows** and choose **Revoke**. It stops showing Visor at once. Pairing it again needs a new setup code.

## Update the app from Visor

![The Frame app card in Settings, Frame: the APK Visor holds with its version, build and signing key, the Wall frame waiting for a tap on Install, and the Relaxation Vault frame offline with its Update button off](../../../../assets/screenshots/settings-frame-app.webp)

Once a frame runs a version of the app that can take updates, Visor can send it the next one over its own connection, with no cable. The first version with updates still goes on over USB once, with `adb install -r` as in [Install the app](#install-the-app).

1. In **Settings, Frame**, under **Frame app**, choose **Add the APK** and pick the frame's APK, such as a release's `Visor-Frame-<version>.apk`. Visor reads its version and the key it's signed with from the file, and refuses anything that isn't the frame's app. The next APK replaces it.
2. Each paired frame is listed with the version it runs and its own **Update** button, named for the frame. Choose it.
3. The frame downloads the APK from Visor, checks it's the exact file Visor announced and that it's the frame's app signed with the same key as the one installed, then hands it to Android. A card on the frame says what's happening.
4. Android asks before it installs, so tap **Install** on the frame. The app closes for a moment and comes back by itself.

**Update** stays off, with the reason beside it, whenever Android would refuse the APK: when it's signed with another key, when it's older than the app on the frame, while the frame is offline, or when the frame runs a version that doesn't say which build it is. To send the version a frame already runs, tick **Reinstall this version**. Android doesn't install an older version over a newer one from an app, so going back needs `adb install -r -d` over USB.

Settings, Frame shows how it goes: sent, downloading, waiting for the tap, updated once the frame reconnects with the new version, or why it didn't install. Only a paired frame can download the APK, and only over its own pinned connection. The web version of the frame can't install anything, so switch the frame to the native version before you update it.

### Allow installs on the frame

Android 6 installs an app from outside its store only while **Unknown sources** is on, under Settings, Security. If it's off, the frame's card says so and its **Open Android settings** button opens Settings. Turn it on, then choose **Update** again.

### Update without a tap

Android installs updates with no tap when the frame's app is the frame's _device owner_. That takes one adb command, once, over USB:

```sh
adb shell dpm set-device-owner com.visor.frame/.FrameAdmin
```

Android allows it only on a frame with no accounts and one user. Only one app can be a device owner, so the command fails if another kiosk app already is one. While the app is the device owner, Android won't uninstall it, and Android 6 turns off its backup service, which the frame's app doesn't use. To undo it, run `adb shell am start -n com.visor.frame/.Setup --ez owner false`. The app asks Android for nothing else as device owner.

## When it fails

| What you see                                    | What to do                                                                                                                                |
| ----------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| **Pair a frame** says to share on this network  | Turn on Share on this network, then come back to Settings, Frame.                                                                         |
| The frame says to pair again                    | It was revoked, or its setup code was used or expired. Make a new code and run the command again. In a browser, sign in to Visor instead. |
| The frame's data looks old                      | It marks old data and keeps reconnecting. Check Visor is running and Share on this network is still on.                                   |
| `adb install` fails with a signature error      | The installed app was signed with another key. Uninstall it, install again, then pair again.                                              |
| No photos                                       | Connect Immich and choose Recent photos or an album under Photos.                                                                         |
| Nothing on the Home tab                         | Connect Home Assistant, then add devices to the Home tab in **Edit screens**.                                                             |
| **Update** says the frame hasn't said its build | Install a version of the app with updates over USB once, and use the native version, not the web version.                                 |
| The update says Unknown sources is off          | Turn on Unknown sources in the frame's Settings, Security, then choose **Update** again.                                                  |
| The update says it was cancelled                | Someone chose Cancel on Android's install screen. Choose **Update** again and tap **Install** on the frame.                               |
