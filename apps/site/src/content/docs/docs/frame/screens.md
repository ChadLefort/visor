---
title: Screens and cards
description: Arrange the wall frame's tabs, pages and cards in the Screens editor.
---

Every screen on the [wall frame](/docs/frame/overview/) is a 16-by-10 card grid configured in Settings, Frame. New frames start with Today, Calendar, an empty Home tab and Weather, with the clock and upcoming events over photos.

![The Screens editor in the web app, on the Home tab: the strip of screens along the top, Cards on the left, the Home tab drawn as the frame draws it with its room chips, and the tab's Name, Icon, rooms and Center the cards on the right](../../../../assets/screenshots/frame-screens.webp)

Under Settings, Frame, **Screens**, click any miniature screen or **Edit screens** to open the editor. **Size** sets compact, standard or large scale. **Back to photos after** sets the idle timeout (30 seconds, 1, 2, 5 or 10 minutes, or **Never**). With **Never**, the tabs stay up until someone taps the photos button in the frame's header. [Night](/docs/frame/night/) still takes over on schedule, and live cameras do not prevent idle timeout.

## Tabs

The top strip shows **Photos**, your tab group, the idle timeout pill and **Night**. **Add a tab** at the end of the group adds one, up to six. Drag tabs to reorder them. In the web app, you can also press `Enter` on a tab's grip and use the arrow keys. Clicking any screen previews it live with your real data.

Select a tab to set its **Name**, **Pages** and **Icon**, which you can search for or take off with **Remove icon**. **Center the cards** is there too, and so is **Show rooms as chips above the cards** when the tab holds devices or cameras. **Remove this tab** works on any tab but the last one. In the web app, the URL tracks your active screen, page and card so reloads keep your place.

### Pages

Each tab supports up to five swipeable pages. Add pages from the plus under a tab, drag them to reorder, and delete extra pages with the bin icon. In the web app, `Enter` on a page's grip plus the arrow keys reorders them too. Use **Move to page** on a card to relocate it to the first open spot on another page. Each device can appear on at most one page per tab.

### Room chips

With room chips enabled, selecting a room shows only that room's devices and cameras packed cleanly from the top left across pages, hiding non-device cards until you pick **All**. Select a chip in the editor to preview packing, and return to **All** to edit layout. Each chip defaults to Home Assistant's room icon, which you can override in the tab panel.

### Centering

**Center the cards** centers each page's cards (and packed room cards) vertically and horizontally below the header and chips, snapping to half-cells when needed. Moving and resizing in the editor still snap to whole grid cells.

## Cards

- **Adding.** Drag items from **Cards** (Needs you, Events, Calendar, Todos, Working, Weather, Clock, plus **Server** and **Busiest containers** with [Beszel](/docs/connect/beszel/)) or press `Enter` to place them in the first free spot. On tabs, **Devices** searches and filters [Home Assistant](/docs/connect/home-assistant/) devices and cameras. Adding a device pins it, and removing its last card unpins it.
- **Moving and resizing.** Drag cards to move and corners to resize on the grid, keeping row 0 clear for the tab header. Arrow keys move by one cell, `Shift` plus arrows resize, and `Delete` removes. Overlapping cards turn red, and the later card is dropped on save.
- **Inspector.** Configure **Title** (**Use that** resets to Home Assistant's name), **Icon** and **Size** (**Small**, **Medium** or **Large**). Device cards other than thermostats and cameras stop at **Medium**. The button at the bottom takes the card off and names its screen, such as **Remove from Home**. Card-specific options include light **Quick brightness** (five ascending levels, **Reset** restores 10, 30, 50, 75 and 100%), camera **Fill the frame when the doorbell rings**, vacuum **Card shows** (**Routines** or **Buttons**), weather **Shows** (**Now**, **Hours** or **Days**) and server **System**.

### What a card shows at each size

| Card            | Small                                       | Larger                                                                                                            |
| --------------- | ------------------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| Thermostat      | Number, mode and status                     | 6+ wide adds minus/plus buttons; 5x4+ shows a dial with modes                                                     |
| Sensor          | Current value                               | 5+ wide adds a 24-hour graph; arrow opens detail screen                                                           |
| Speaker         | Now playing, previous, play, pause and next | Arrow opens detail screen; the web version needs 6+ wide for previous and next                                    |
| Light           | Icon, name and brightness                   | 4+ tall adds a brightness bar                                                                                     |
| Weather (Now)   | Icon and temperature                        | 4x3+ adds sky, condition, feels-like and high/low; 6+ tall adds sensor readings                                   |
| Weather (Hours) | Times, sky and temperatures                 | 3+ tall adds rain chance; 4+ tall adds sunrise and sunset                                                         |
| Weather (Days)  | As many days as fit, up to seven            |                                                                                                                   |
| Calendar        | Month, week and agenda                      | 10+ wide adds a panel with the picked day                                                                         |
| Events          | As many rows as fit                         | 8x4+ shows next event with countdown, following event and a timeline of the day                                   |
| Lists           | As many rows as fit                         |                                                                                                                   |
| Camera          | Name and last event                         | 4x3+ plays live video; arrow opens full video, today's events and doorbell settings                               |
| Vacuum          | Status, battery and routines                | Arrow opens rooms, routines, suction, settings, upkeep and history                                                |
| Server          | Side-by-side CPU, memory and disk           | 3+ tall stacks meters; 4+ tall adds sizes; 5+ wide and 4+ tall adds network, temp and containers; 5+ tall adds OS |
| Containers      | As many rows as fit                         |                                                                                                                   |
| Fan             | Speed and switch                            | Speed buttons once they fit, from 3 wide for two speeds to 6 wide for six                                         |

See [Today](/docs/frame/today/), [Home devices](/docs/frame/home/), [Cameras and the doorbell](/docs/frame/cameras/) and [Servers](/docs/frame/servers/) for full card behavior.

## The cards over the photos

Select **Photos** in the top strip to place the clock, current weather, next events, due todos and Needs you over idle photos. Cards adapt to size just like tab cards, except Needs you omits action buttons because tapping wakes the frame. Empty cards hide completely so the photo stays unobstructed.

With **Photos** selected and no card picked, adjust **Card opacity** (0 to 100%, default 74%) and **Blur behind the cards** (0 to 24 pixels, default 0). Blur adds slight draw overhead when photos change.

## On the iPhone

In the iPhone app, Settings, Frame, **Edit screens & cards** lists the screens, with no grid to drag on. **Add tab** is at the end of the tabs, and **Edit** lets you drag them into a new order. Pages can't be reordered there.

Open a screen and tap **Add card** to put a card in the first free spot, or tap a card to change its title, icon, **Size preset**, position and size. A card that overlaps another can't be saved.

Some names differ. **Size** is **Text & card size**, **Back to photos after** is **Return to photos after**, and **Card opacity** and **Blur behind the cards** are **Panel opacity** and **Panel blur**. Set **Quick brightness**, the doorbell option, **Card shows** and the weather card's **Shows** in the Mac or web app.
