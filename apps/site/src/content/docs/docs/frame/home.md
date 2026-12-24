---
title: Home devices
description: Lights, covers, locks, fans, sensors, speakers and vacuums from Home Assistant on the wall frame.
---

The [wall frame](/docs/frame/overview/)'s Home tab displays [Home Assistant](/docs/connect/home-assistant/) devices pinned in the [Screens editor](/docs/frame/screens/). Visor proxies all calls so Home Assistant's token never reaches the frame. Any tab can hold devices, and tabs with room chips filter by room.

![The Home tab with its cards centered under room chips for the Test Chamber, Observation Deck, Relaxation Vault and Lab: the Relaxation Vault Thermostat's dial, the Test Chamber 19 Cam, two lights, a lock, blinds and a temperature graph](../../../../assets/screenshots/frame-home.webp)

Tap a card's arrow to open the device's full screen when it has extra controls. See [Screens and cards](/docs/frame/screens/#what-a-card-shows-at-each-size) for size breakpoints.

## Lights

Tap a light card's icon to toggle power. Dimmable lights show a brightness slider (below 4 cells tall) or a brightness bar (4 tall and up). Dragging sets brightness without swiping tabs and snaps to the five **Quick brightness** marks (default 10, 30, 50, 75 and 100%). Cards at least 4 wide by 3 tall also show those levels as buttons.

## Covers, locks and fans

- **Covers.** Position-aware covers (like blinds) let you drag to position or pick 0, 25, 50, 75 or 100%, sending on release, with **Open**, **Stop** (if supported), **Close** and **Tilt** (if supported). Covers with no device class in Home Assistant say **Up** and **Down** instead. Covers without position or tilt stay on the card with no detail screen.
- **Locks.** Show lock state with one toggle button, plus door sensor and battery status when present.
- **Fans.** Show speeds (on cards [wide enough for the buttons](/docs/frame/screens/#what-a-card-shows-at-each-size)), presets, oscillation and direction when reported. Plain switch fans have no detail screen.

Unlocking a lock, opening or closing a garage door, gate or door, and disarming an alarm require confirmation on the frame within about 30 seconds. Locking and arming happen immediately.

## Sensors

A sensor's detail screen shows the current reading, today's low and high with timestamps, the 24-hour average, and a **24 h**, **7 days** or **30 days** graph. Seven- and 30-day graphs use Home Assistant hourly statistics when recorded, falling back to recorder history (10 days by default), cached for five minutes per sensor. Below the graph, other sensors and thermostats in the same room link to their own screens beside the outdoor temperature.

## Speakers

Speaker cards play, pause and skip. Their detail screen adds artwork, track metadata, volume and any extra features the speaker exposes:

- Drag the progress bar to seek, and toggle **Shuffle** or **Repeat** when supported.
- **Play on** groups or ungroups other pinned speakers within the same integration (such as Sonos or Music Assistant).
- **Up next** displays the upcoming queue for Music Assistant speakers.

## Vacuums

![The Cleanup Bot's screen: a map with the Break Room, Test Chamber, Lab and Elevator and the robot in the Test Chamber, Draw an area, its After a Test and Gel Spill routines, Docked at 100%, Suction, Cleaning Mode, Clean everywhere and Dock](../../../../assets/screenshots/frame-vacuum.webp)

Vacuum cards show status, battery and up to two routines while docked, switching to Pause/Dock while cleaning or Resume/Dock when paused or stuck. To show Start/Pause, Stop, Dock and Locate buttons instead, set **Card shows** to **Buttons** in Edit screens (narrow cards drop Locate, then Stop).

Tap the arrow for the vacuum screen:

- **Rooms.** Pick rooms mapped to Home Assistant areas. When Home Assistant provides a calibrated map (such as Roborock's custom map integration), the screen renders it with live robot position and tappable room labels.
- **Draw an area.** On Roborock maps, drag a rectangle to clean that zone. Use **Clear** or **Pick rooms** to switch back.
- **Routines, Suction and modes.** Shows routine buttons (excluding settings/reset buttons), fan speeds and mode selects. App-defined options like Custom appear only while active.
- **Clean and Dock.** Starts cleaning selected rooms, the drawn area or everywhere, or sends the robot home.
- **Upkeep.** Shows consumables (brushes, filters, sensors with **Clean soon** or **Replace soon**), dock status, errors (**None right now**), **Do Not Disturb** schedule, **Voice** volume, totals and the past week's cleaning history.

## Smaller devices

Switches, door/window sensors, scenes, alarms, garage doors/gates/doors and people open as an overlay sheet over the current tab:

- **Switch.** Toggle, time in current state and live wattage if reported.
- **Door or window sensor.** Open/Closed state and duration.
- **Scene.** **Run** button and current state of included devices.
- **Alarm.** Arms immediately in supported modes and confirms before **Disarm**. Numeric PINs open a keypad; text codes must be entered in Home Assistant.
- **Garage door, gate or door.** Shows the valid action for its current state (Open, Close, Stop or both if unknown) with confirmation.
- **Person.** Shows location (Home, Away or zone), since when (also shown on cards 4+ wide if today) and phone battery if reported.

For cameras, see [Cameras and the doorbell](/docs/frame/cameras/).
