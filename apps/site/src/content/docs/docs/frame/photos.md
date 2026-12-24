---
title: Photos
description: Show your recent Immich photos or an album on the wall frame, and choose their order, timing and fit.
---

When idle, the [wall frame](/docs/frame/overview/) cycles through your recent [Immich](/docs/connect/immich/) photos or a chosen album behind your overlay cards. Connect Immich first using an API key (see [Tokens and keys](/docs/connect/tokens/)).

Configure source, order and display duration (**Each photo**, 5 seconds to 1 hour) under Settings, Frame, **Photos**. The frame's [quick controls](/docs/frame/quick-controls/#photos) also change source and order and can pause the slideshow locally.

| Order    | Behavior                                                |
| -------- | ------------------------------------------------------- |
| In order | Plays photos in the source's original order             |
| Shuffled | Plays every photo once in random order, then reshuffles |

Swipe across a photo to move forward or back, or tap to open the tabs.

## Where the photos come from

Pick **Recent photos**, any Immich album, or **No photos**. Settings previews the selected set and shows its count. The iPhone app says **Off** for **No photos** and **Change photo every** for **Each photo**.

- **Recent photos** pulls your newest 120 timeline photos (skipping videos and archived, hidden, locked or trashed items) and refreshes every 15 minutes. Requires `asset.read` on your Immich key.
- **Albums** send up to 500 photos (no videos) in album order.

## How a photo fits

Pick one under **Fit**. The iPhone app calls them **Fit** and **Fill**.

- **Whole photo** displays the entire image on your theme background unless filling the screen crops 10% or less. Two consecutive portrait photos display side by side.
- **Fill the screen** crops around faces detected by Immich (weighting larger faces higher, requires `face.read`). Without faces, Visor detects a prominent subject on a small copy and crops around it, defaulting slightly above center if none stands out. Visor caches these results per photo and asks Immich again each day about photos without faces.

Photos are capped at 1280 by 800 pixels and served through Visor so the frame never contacts Immich or receives its API key. Paired frames can switch sources from [quick controls](/docs/frame/quick-controls/). See [Immich](/docs/connect/immich/#photos-on-the-frame) for caching details.

## The cards over the photos

Place the clock, current weather, upcoming events, due todos and Needs you anywhere on the idle screen from **Photos** in the [Screens editor](/docs/frame/screens/#the-cards-over-the-photos), along with panel opacity and background blur.
