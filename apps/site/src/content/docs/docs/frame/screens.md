---
title: Screens and cards
description: Arrange the wall frame's tabs, pages and cards in the Screens editor.
---

Every screen on the [wall frame](/docs/frame/overview/) is a grid of cards you arrange in Settings, Frame. A new frame starts with Today, an empty Home tab and Weather, and the clock and next events over the photos.

![The Screens editor on the Home tab: the strip of screens along the top, Cards on the left, the Home tab drawn as the frame draws it with its room chips, and the tab's Name, Icon, rooms and Center the cards on the right](../../../../assets/screenshots/frame-screens.webp)

In Settings, Frame, **Screens** shows each of the frame's screens in miniature. Choose one, or **Edit screens**, to open the Screens editor, a page of its own. **Size** makes everything on the frame compact, standard or large. **Back to photos after** is how long the frame waits without a touch before it goes back to the photos: 30 seconds, 1, 2, 5 or 10 minutes, or **Never**, when the dashboard stays until someone taps the photos button. [Night](/docs/frame/night/) still takes over at its hours, and a camera on screen doesn't keep the frame awake.

## Tabs

Each screen is a grid 16 cells wide and 10 tall, and every card on it sits on whole cells. The editor's strip shows every screen in order: **Photos**, a tap to the tabs in their group, back to the photos after the time you chose without a touch (choose the pill to change it), and **Night** at its hours. Drag a tab inside the group to move it. With the keyboard, press Enter on its grip, move it with the arrow keys and press Enter again. **Add a tab** adds up to six. Pick a screen to see it below, drawn the way the frame draws it with your own weather, events, to-dos and devices, and the idle screen over a photo from your album.

A picked tab has its **Name**, an **Icon** beside its name in the frame's tabs, **Center the cards**, its **Pages**, and **Remove this tab**. The last tab can't be removed. A tab with devices or cameras, which belong to rooms, also offers **Show rooms as chips above the cards**. To pick an icon, search by name. The icons that match show as you type, and **Remove icon** takes it off. The editor keeps the screen, page and card you picked in the address, so a reload or a link keeps your place.

### Pages

A tab can have up to five pages, which the frame swipes through in order. Under a tab with more than one, the strip shows its pages as small numbered thumbnails. Pick one to show it, or choose the plus under the picked tab to add a page. In the tab's panel, **Pages** lists them. Drag a page's grip to reorder them, or press Enter on the grip, move it with the arrow keys and press Enter again. Remove any page but the last with its bin. A picked card can **Move to page**, and it lands at the first free spot there. You can't choose a page with no room for it. A card you add goes on the page shown, and a device is on one page of a tab at most.

### Room chips

When a tab shows its rooms as chips, picking a room on the frame shows only that room's devices and cameras, packed from the top left with no gaps, page after page, as many as fit. Lists, the clock and the weather hide until you pick **All**. Pick a chip in the editor's preview to see exactly how the frame packs them, and pick **All** to move cards again. Each chip has Home Assistant's icon for its room. The tab's panel lists the rooms, and you can pick another icon for each there.

### Centering

With **Center the cards** on, each page's cards sit together in the middle of the space below the header and any chips, by half a cell when the space left is odd, and a room's packed cards do too. It only changes where they're drawn. The editor's preview shows them centered, and moving or resizing a card still moves it a whole cell on the grid.

## Cards

- On the left, **Cards** adds Needs you, Events, To-dos, Working, the weather or the clock, and with [Beszel](/docs/connect/beszel/) connected a **Server** or **Busiest containers**. Drag one onto the frame, or press Enter to put it in the first free spot. A new server card shows the first of Beszel's systems the tab doesn't show yet. On a tab, **Devices** lists [Home Assistant](/docs/connect/home-assistant/)'s devices and cameras. Search them, narrow them to a room or a kind, and add one with its plus. Those already on the tab come first, with a check, and choosing one picks its card. A device you add is pinned, and removing its last card unpins it.
- Drag a card to move it and its corner to resize it. Both snap to cells. Row 0 of a tab is its header and stays clear. The arrow keys move the picked card a cell, Shift and the arrow keys resize it, and Delete removes it. Cards that overlap show in red. The later of two that overlap is dropped when it saves, so move one first.
- On the right, a picked card has its **Title** (**Use that** goes back to Home Assistant's name), an **Icon**, its **Size** (**Small**, **Medium** or **Large**, where the frame changes what it shows) and **Remove**. A light card has **Quick brightness**, the five levels its buttons set, each above the one before. **Reset** goes back to 10, 30, 50, 75 and 100 percent. A camera card can **Fill the frame when the doorbell rings**. A vacuum card's **Card shows** picks its routines or its own buttons. A weather card shows the weather now, the next hours or the next days. A server card has its **System**.

### What a card shows at each size

Cards show more as they grow:

| Card        | Small                              | Larger                                                                                                                                                               |
| ----------- | ---------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Thermostat  | Its number, mode and status        | From 6 wide, minus and plus beside the target; from 5 wide and 4 tall, a dial with its modes                                                                         |
| Sensor      | Its value                          | From 5 wide, a graph of the last 24 hours. Its arrow opens its screen                                                                                                |
| Speaker     | What's playing, play, pause        | From 6 wide, previous and next too. Its arrow opens its screen                                                                                                       |
| Light       | Icon, name and brightness          | From 4 tall, a brightness bar beside it                                                                                                                              |
| Weather now | Icon and temperature               | From 4 wide and 3 tall, on its sky with the condition, feels like, high and low; from 6 tall, readings under the sky                                                 |
| Next hours  | Times, sky and temperatures        | From 3 tall, the chance of rain; from 4 tall, sunrise and sunset                                                                                                     |
| Events      | As many rows as fit                | From 8 wide and 4 tall, the next event big with how soon it starts, the one after it, and the rest of the day as a line: its events, now, and the night after sunset |
| Lists       | As many rows as fit                |                                                                                                                                                                      |
| Camera      | Name and last event                | From 4 wide and 3 tall, live video while the tab shows; its screen: the live video, today's rings and motion, and the doorbell's settings                            |
| Vacuum      | Status, battery and routines       | Its screen: rooms, routines, suction and settings, and its upkeep and history                                                                                        |
| Server      | CPU, memory and disk, side by side | From 3 tall, one under another; from 4, with their sizes; from 5 wide too, network, temperature and containers; from 5 tall, its operating system                    |
| Containers  | As many rows as fit                |                                                                                                                                                                      |
| Fan         | Its speed and a switch             | From 5 wide, its speeds beside the switch, when it has them                                                                                                          |

[Today](/docs/frame/today/), [Home devices](/docs/frame/home/), [Cameras and the doorbell](/docs/frame/cameras/) and [Servers](/docs/frame/servers/) cover what each kind of card does.

## The cards over the photos

You edit the cards over the idle photos the same way, from Photos in the strip. They can be the clock, the weather now, next events, due to-dos and Needs you, anywhere on the grid. Each draws what its size allows, the way the same card does on a tab: the weather now on its condition's sky, events as a list or, from 8 by 4, Next up with the day as a line, to-dos with when they're due, and Needs you as a small pill or, from 4 by 3, the list of what needs you without its buttons, since a tap there wakes the frame. A list shows as many whole rows as fit, and its title from two rows high. A card with nothing to show steps aside and leaves the photo alone.

With Photos picked and no card, the panel beside the screen sets the look of the cards' panels. **Card opacity** is how much of the theme's background they show, from 0 to 100%, and **Blur behind the cards** blurs the photo under them, from none to 24 pixels. They start at 74% and no blur. The preview follows a slider as it moves, and the frame changes once you let go. A blur gives the frame a little more to draw each time a photo changes.
