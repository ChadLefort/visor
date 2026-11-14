---
title: Photos
description: Show your recent Immich photos or an album on the wall frame, and choose their order, timing and fit.
---

While nobody touches it, the [wall frame](/docs/frame/overview/) shows your recent [Immich](/docs/connect/immich/) photos or one album, with the cards you chose over them. Connect Immich first with an API key; [Tokens and keys](/docs/connect/tokens/) says where to make one.

In Settings, Frame, **Photos** chooses where the photos come from, their order and how long each photo stays, from 5 seconds to an hour. The frame's [quick controls](/docs/frame/quick-controls/#photos) choose the source and order too, and can pause the slideshow on that frame.

| Order    | What the frame does                                           |
| -------- | ------------------------------------------------------------- |
| In order | Goes through the photos in the source's own order             |
| Shuffled | Shows every photo once in a random order, then shuffles again |
| Random   | Picks any photo each time, never the same one twice in a row  |

On the frame, swipe across a photo to go to the next or the previous one. A tap opens the tabs.

## Where the photos come from

The menu beside the thumbnails starts with **Recent photos**, then your albums by name, then **No photos**. Beside it, Settings shows **Your last 120** or how many photos the album holds, and the thumbnails show what the frame shows.

**Recent photos** are the newest 120 photos on your Immich timeline, newest first. Videos stay out, and so do the photos you archived, hid, locked away or moved to the trash. Visor looks again every quarter hour, so a photo you take shows up on the frame soon after Immich has it. It reads them with the same `asset.read` permission the albums need; if Immich refuses, Settings asks you to give Visor's Immich key `asset.read`.

An album shows its own photos in its own order.

## How a photo fits

**Fit** is **Whole photo** or **Fill the screen**. A whole photo fills the screen only when that crops at most a tenth of it; otherwise it shows all of it on the theme's background. Two portrait photos in a row show side by side.

Filling the screen crops around the faces Immich found, with bigger faces counting more. Immich only finds people's faces, so for a photo without any, such as one of a pet, Visor looks at a small copy of the photo for a subject that stands out from its background and crops around that. When nothing clearly stands out, as in a landscape, the crop keeps a point a little above the middle. If Immich refuses to say where faces are, Settings asks you to give Visor's Immich key `face.read`. Visor asks Immich about each photo once, and again a day later about photos where it hadn't found faces yet; it looks for a photo's subject once, and again only if the photo is edited.

Visor sends an album's photos, not its videos, up to 500, each at most 1280 by 800 pixels. A frame loads only the photos of the chosen source, though a paired frame may change that source from its [quick controls](/docs/frame/quick-controls/), as Settings can. The frame never talks to Immich itself, and Immich's key never leaves Visor. [Immich](/docs/connect/immich/#photos-on-the-frame) has how Visor keeps the photos.

## The cards over the photos

The clock, the weather now, the next events, due to-dos and Needs you can sit over the photos, anywhere on the grid. Edit them from **Photos** in the [Screens editor](/docs/frame/screens/#the-cards-over-the-photos), with how see-through their panels are and how much the photo behind them blurs.
