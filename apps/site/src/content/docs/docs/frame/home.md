---
title: Home devices
description: Lights, covers, locks, fans, sensors, speakers and vacuums from Home Assistant on the wall frame.
---

The [wall frame](/docs/frame/overview/)'s Home tab shows the [Home Assistant](/docs/connect/home-assistant/) devices you pin to it in the [Screens editor](/docs/frame/screens/), each as a card that changes it at a tap. Visor talks to Home Assistant for the frame, so Home Assistant's token never reaches the frame. Any tab can hold devices, and a tab with room chips shows one room's devices at a time.

![The Home tab with its cards centered under room chips for the Test Chamber, Observation Deck, Relaxation Vault and Lab: the Relaxation Vault Thermostat's dial, the Test Chamber 19 Cam, two lights, a lock, blinds and a temperature graph](../../../../assets/screenshots/frame-home.webp)

A card's arrow opens the device's own screen, when it has more than the card shows. [Screens and cards](/docs/frame/screens/#what-a-card-shows-at-each-size) has what each card shows at each size.

## Lights

A light's card turns it on and off. A light that dims also shows its brightness, as a slider across the card below 4 cells tall and as a brightness bar from 4 tall. A drag sets the brightness without swiping tabs, and the icon turns it on or off. Each slider marks the card's five **Quick brightness** levels, which are 10, 30, 50, 75 and 100 percent unless you chose others. A tap near a mark sets exactly that level, and a drag snaps to a mark close by. On a tall card four or more wide, the levels are buttons under the bar too. Its arrow opens the light's screen.

## Covers, locks and fans

- **A cover** that reports where it is, like blinds, draws its window. Drag the blind's foot to move it, or pick 0, 25, 50, 75 or 100%. A drag is sent when you let go. **Tilt** shows only for covers that tilt. Up, Stop (when it can stop partway) and Down are always there. A cover that reports neither, like a desk lift, keeps to its card's buttons and has no arrow.
- **A lock** shows what it is in a big ring with one button to change it, and its door and battery when its device has a door sensor or a battery. Unlocking always asks first. Locking never does.
- **A fan** that reports speeds, presets, oscillation or direction shows each of them, and nothing it doesn't report. Its card shows its speeds from 5 wide. A plain fan is only a switch, with no arrow.

Unlocking a lock asks on the frame first, and so does opening or closing a garage door, gate or door, and disarming an alarm. Visor refuses the change unless the frame confirmed it within about 30 seconds. Locking and arming happen at once.

## Sensors

A sensor's arrow opens its screen: the reading large, with today's low and high and the times they came, and the average over the last 24 hours. **24 h**, **7 days** and **30 days** pick how far back its graph goes, on a grid of round values with the low and high marked. Seven or thirty days come from Home Assistant's hourly statistics when the recorder keeps them for the sensor. Otherwise they come from its history, which Home Assistant keeps for 10 days by default. Visor reads them for that one sensor when you pick them and holds them for five minutes. Under the graph, the room's other readings and thermostat each open their own screen, beside the temperature outside.

## Speakers

A speaker's card plays, pauses and skips. Its arrow opens its screen: the artwork, the track and artist, where it is in the track, previous, play or pause and next, and what the speaker reports beyond that:

- A drag along the track seeks, and **Shuffle** and **Repeat** (off, all, then one) show when the speaker has them.
- The volume bar sets the volume as you drag.
- **Play on** lists the other speakers pinned to the frame that Home Assistant can group with it. Pick one to play there too, or pick it again to take it back out. Speakers group only within one integration, such as Sonos or Music Assistant.
- **Up next** is what Music Assistant plays next, for a speaker it plays through. Other speakers don't share their queue with Home Assistant, so theirs doesn't show.

## Vacuums

![The Cleanup Bot's screen: a map with the Break Room, Test Chamber, Lab and Elevator and the robot in the Test Chamber, Draw an area, its After a Test and Gel Spill routines, Docked at 100%, Suction, Cleaning Mode, Clean everywhere and Dock](../../../../assets/screenshots/frame-vacuum.webp)

A vacuum's card says what it's doing and its battery. Docked, it offers its first two routines. While it cleans, it offers Pause and Dock, and when it's paused or stuck, Resume and Dock. On a narrow card the routines show only their icons. To always show the vacuum's own buttons instead, pick the card in Edit screens and set **Card shows** to **Buttons**. Those are Start or Pause, Stop, Dock and Locate. On the narrowest cards Locate drops out first, then Stop. While it cleans, the robot in its icon works too. Its arrow opens its screen:

- **Rooms** cleans only the rooms you pick. The rooms come from Home Assistant's own mapping of the vacuum's rooms to areas, which you set on the vacuum in Home Assistant. When Home Assistant also draws its map with rooms and calibration points, as Roborock's custom map integration does, the screen shows that map in the frame's colors instead, and a room's name on it picks the room. The robot shows where it is.
- **Draw an area**, beside Rooms on a Roborock's map, cleans only the rectangle you drag across the map instead, as Roborock's own app does. **Clear** takes it off, and **Pick rooms** goes back to rooms.
- **Routines** are the everyday buttons on the vacuum's device, like a Roborock's saved routines. Buttons Home Assistant files under its settings, like resets, stay out.
- **Suction** is the vacuum's fan speeds, and each select on its device with a real choice, like a mop mode, gets its own row. Options set up in the vacuum's own app, like Custom, show only while they're in use.
- **Clean** cleans the rooms picked or the area drawn, or everywhere with neither. **Dock** sends it home.
- **Upkeep**, at the top, opens its upkeep and history. Each part shows only when the vacuum reports it:
  - Its brushes, filter and sensors, from its consumable sensors, with the hours or share of their life left, and **Clean soon** or **Replace soon** once they're due.
  - What's at the dock, like the water tank or the mop, from its binary sensors.
  - Its errors, or **None right now**.
  - **Do Not Disturb** and its hours, and its **Voice** volume. These change the vacuum's own switch and number.
  - Its totals and last week's cleans, each with how long it spent cleaning, from Home Assistant's history.

## Smaller devices

A switch, a door or window sensor, a scene, an alarm, a garage door, gate or door, and a person each have an arrow on their card that opens a sheet over the tab, with the tab still in view behind it. Tap outside the sheet or choose Close to close it.

- **A switch** shows On or Off with its toggle, how long it's been that way, and its power now when a power sensor on its device reports one.
- **A door or window sensor** shows Open or Closed, and since when.
- **A scene** has **Run** and lists its devices as they are now.
- **An alarm** arms at once, in the ways Home Assistant says it can. Once armed, it offers **Disarm**. When it wants a number code, the sheet has a keypad, and its card's buttons open the sheet. You can enter a text code only in Home Assistant. Disarming asks first.
- **A garage door, gate or door** offers the one move its state calls for: Open when closed, Close when open, Stop while it moves when it can stop, and both when its state is unknown. Each asks first.
- **A person** shows where they are, Home, Away or a Home Assistant zone, since when, and their phone's battery when its tracker reports one. From four cells wide, their card says since when too, when that was today.

Cameras have a page of their own: [Cameras and the doorbell](/docs/frame/cameras/).
