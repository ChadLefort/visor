---
title: Immich
description: Show your recent Immich photos or an album on a wall frame paired with Visor.
---

With Immich connected, a [wall frame](/docs/frame/photos/) paired with Visor shows your recent Immich photos or one of your albums while it's idle. Visor reads them with an API key, shrinks each photo to the frame's width and keeps it on disk, so the frame never talks to Immich itself.

Configure it under **Bot**, **Connectors**, **Immich**. Choose Recent photos or an album under Settings, Frame.

## Before you start

Make an API key in Immich: open **Account settings**, then **API keys**, and choose **New API key**. Give it only these permissions:

| Permission   | Why Visor needs it                                                                  |
| ------------ | ----------------------------------------------------------------------------------- |
| `album.read` | Lists your albums and what's in them.                                               |
| `asset.read` | Reads each photo's details, and finds your recent photos.                           |
| `asset.view` | Fetches each photo's preview to show, and a small copy to find its subject.         |
| `face.read`  | Optional. Finds the faces in each photo, so a cropped photo keeps the people in it. |

Copy the key now, because Immich shows it once.

## Connect

1. In Visor, open Bot, Connectors, Immich.
2. In **Address**, enter where Immich opens in your browser, like `http://immich.local:2283`.
3. Paste the key into **API key**.
4. Choose **Save changes**.

The card then says **Connected**, with how many albums the key can see. Visor keeps the key in its database and never sends it to a browser or a frame.

Changing the address later needs the key again. Visor never sends a saved key to a different server.

## Photos on the frame

Visor sends only photos, not videos, and leaves out the ones you archived, hid, locked away or trashed. From an album it sends up to 500, in the album's own order. Otherwise it sends your newest 120 from the timeline. The frame can shuffle them. Each one is Immich's preview, fitted inside 1280 by 800 pixels as a JPEG and never enlarged. Visor keeps them in the `frame-photos` folder of its profile. The folder holds up to 400 MB and drops the photos shown longest ago first. Changing the address or disconnecting empties it.

When the frame fills the screen and has to crop a photo, it keeps the people in it. Visor asks Immich where it found faces and centers the crop on them, with bigger faces counting more. For a photo without faces, Visor centers the crop on a subject that stands out from the background, such as a cat on the floor. When nothing stands out, it centers on a point a little above the middle. Visor asks about each photo once and keeps the answer beside the photos. For photos where Immich hadn't found any faces yet, it asks again a day later. Without `face.read`, Visor crops photos a little above the middle.

## Disconnect

Choose **Disconnect**, then **Save changes**. **Keep it** undoes it before you save.

## When it fails

| Message                                                                         | What to do                                                        |
| ------------------------------------------------------------------------------- | ----------------------------------------------------------------- |
| Immich rejected the API key.                                                    | Make a new key and paste it.                                      |
| The Immich API key needs the album.read, asset.read and asset.view permissions. | Edit the key in Immich and add the missing permissions.           |
| The Immich API key needs the asset.read permission to list photos.              | Edit the key in Immich and add `asset.read`.                      |
| Immich did not answer.                                                          | Check the address opens from the machine running Visor's backend. |

The card says **Can't reach it** while Immich is away. The frame keeps showing the photos it already has.
