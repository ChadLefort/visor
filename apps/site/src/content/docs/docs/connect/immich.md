---
title: Immich
description: Show your recent Immich photos or an album on a wall frame paired with Visor.
---

Connect Immich in **Settings**, **Frame**, under **Photos**, to show recent photos or an album on a paired [wall frame](/docs/frame/photos/). Visor fetches and resizes photos on the backend so the frame never contacts Immich directly. Choose Recent photos or an album in the same place. The iPhone app shows Immich's status under **Settings**, **Connectors** but can't set it up.

## Before you start

Create an API key in Immich under **Account settings**, **API keys**, **New API key** with only these permissions:

| Permission   | Purpose                                                               |
| ------------ | --------------------------------------------------------------------- |
| `album.read` | List albums and their contents.                                       |
| `asset.read` | Read photo metadata and list recent photos.                           |
| `asset.view` | Fetch photo previews and small copies for subject detection.          |
| `face.read`  | Optional. Read face locations so cropped photos keep people in frame. |

Copy the key immediately because Immich shows it once.

## Connect

1. Open **Settings**, **Frame** and choose **Connect Immich** under **Photos**.
2. Enter your Immich URL in **Address**, such as `http://immich.local:2283`.
3. Paste the key into **API key** and choose **Connect**.

Visor shows **Connected** with the album count and stores the key in its database, never sending it to a browser or frame. To change either later, choose **Immich** under Photos, then **Change**. A new address needs the key pasted again.

## Photos on the frame

- **Selection.** Visor sends only photos, skipping videos and archived, hidden, locked or trashed items. It sends up to 500 photos from an album in album order, or your newest 120 timeline photos. The frame can shuffle either.
- **Caching.** Each photo uses Immich's preview fitted inside 1280 by 800 pixels as a JPEG, never enlarged, stored in the `frame-photos` directory of Visor's profile. The cache holds up to 400 MB, evicting the oldest-shown photos first, and clears on address change or disconnect.
- **Smart cropping.** When filling the screen, Visor centers crops on faces from Immich (weighting larger faces higher). Without faces, it centers on a prominent subject, or slightly above center if none stands out. Visor caches crop results per photo and checks photos without faces again every day. Without `face.read`, crops center slightly above the middle.

## Disconnect

Choose **Immich** under Photos in Settings, Frame, then **Disconnect**, and confirm.

## When it fails

| Problem                      | What to do                                                              |
| ---------------------------- | ----------------------------------------------------------------------- |
| API key rejected             | Create a new key and paste it.                                          |
| Missing required permissions | Edit the key in Immich to add `album.read`, `asset.read`, `asset.view`. |
| Missing `asset.read`         | Edit the key in Immich to add `asset.read`.                             |
| Immich did not answer        | Confirm the address opens from the machine running Visor's backend.     |

While Immich is unreachable, Photos says so and the frame keeps displaying cached photos.
