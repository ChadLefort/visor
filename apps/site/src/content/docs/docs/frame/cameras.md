---
title: Cameras and the doorbell
description: Live camera video on the wall frame, and a doorbell that fills the frame when it rings.
---

Camera cards on the [wall frame](/docs/frame/overview/) display [Home Assistant](/docs/connect/home-assistant/) cameras. Add them from **Devices** in the [Screens editor](/docs/frame/screens/).

## Live video

At 4 cells wide and 3 tall or larger, a camera card streams muted live video while its tab is visible (cropping the top and bottom of tall doorbell feeds to fill the card). Sentinel scans while connecting. Streams stay open for 10 seconds after you leave the tab so quick swipes do not reconnect. Smaller cards show the camera name and the last ring or motion time.

Video streams directly from the camera to the frame. Visor brokers setup through Home Assistant without exposing the Home Assistant token. Streams stop after 10 minutes, with **Try again** to reconnect.

## The doorbell

With **Fill the frame when the doorbell rings** enabled on a camera card, a ring opens that camera full screen over whatever the frame is showing, including the night clock. Tap the screen or wait one minute to dismiss it. If a voice satellite is active, [its screen](/docs/frame/voice/) takes priority and the doorbell appears afterward if still within that minute. Frames only respond to rings while connected, throttled to once every 30 seconds.

## A camera's screen

Tap a camera card's arrow to view live video, the last ring and motion times, and today's Home Assistant event history. From here you can toggle **Fill the frame when the doorbell rings** (synced with Edit screens for every card of that camera) or enable **Quiet rings for an hour** to mute full-screen rings across all frames while Visor is running.

Visor detects doorbell and motion events from Home Assistant event entities on the camera device, such as `event.<name>_chime` and `event.<name>_motion`.
