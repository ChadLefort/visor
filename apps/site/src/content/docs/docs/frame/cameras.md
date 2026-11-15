---
title: Cameras and the doorbell
description: Live camera video on the wall frame, and a doorbell that fills the frame when it rings.
---

A camera card on the [wall frame](/docs/frame/overview/) shows one of [Home Assistant](/docs/connect/home-assistant/)'s cameras. Add one from **Devices** in the [Screens editor](/docs/frame/screens/).

## Live video

From 4 cells wide and 3 tall, a camera card plays the camera's live video, muted, while its tab is on screen. The video covers the card. A doorbell's picture is tall, so a wide card crops its top and bottom and keeps the middle. While it connects, Sentinel scans in its place. It connects when the tab shows and lets go 10 seconds after the tab goes, so a quick swipe away and back doesn't start over. A smaller card shows the camera's name and when its doorbell last rang or it last saw motion.

Video goes from the camera to the frame directly. Visor only sets it up through Home Assistant, whose token never leaves Visor. Each view ends after 10 minutes, and **Try again** starts a new one.

## The doorbell

When a camera card's doorbell rings and the card has **Fill the frame when the doorbell rings** on, the frame shows that camera full screen, the whole picture on the theme's background, with "Someone's at the front door" over whatever it was showing, night included. A tap, or a minute, takes the frame back to what it was showing. While a voice satellite is listening or answering, [its screen](/docs/frame/voice/) comes first, and the doorbell shows after if it's still within that minute. A frame hears only rings from while it's connected, and a doorbell rings the frame at most once every 30 seconds.

## A camera's screen

A camera card's arrow opens the camera on its own: the same live video as the card, when its doorbell last rang and it last saw motion, and today's rings and motion from Home Assistant's history, newest first. Under them, **Fill the frame when the doorbell rings** is the same setting as the card's in Edit screens, and changing it here saves it there, on every card of that camera. **Quiet rings for an hour** keeps the doorbell from filling any frame for the next hour and says until when. Turn it off to end it sooner. Quiet rings lasts only while Visor runs.

The frame finds a camera's doorbell and motion events among Home Assistant's event entities on the camera's own device, such as Nest's `event.<name>_chime` and `event.<name>_motion`.
