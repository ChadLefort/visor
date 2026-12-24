---
title: Browser on iPhone
description: Open your dev servers and other web pages in the iPhone app, in their phone or desktop layout.
---

The iPhone app opens your computer's dev servers and regular web pages inside Visor. Because phones cannot reach your computer's `localhost`, Visor gives each running dev server a local network address.

## The Browser list

Open **Browser** from the slide-out or command palette, or [add it to the tab bar](/docs/using/iphone/#choose-your-tabs). The list shows:

- **Running now** holds running dev servers, labeled with the chat whose worktree started them. Worktree APIs are hidden, though APIs discovered outside worktrees still appear. A running server Visor can't offer to the phone shows dimmed with **Can't open on iPhone**.
- **Recently open** holds stopped servers, dimmed with **Stopped** until restarted, and pages remembered on this phone. **Clear** forgets the remembered pages, or swipe one to remove it.

With nothing running or remembered, the list says so, and in a linked group it names the instance you're viewing, like **No sites running on Mac M3**, so you know which machine was asked. Switch instances from the top of the slide-out to check another.

To open an unlisted page, tap **New page** at the top right and type or paste its URL. Worktree dev servers also show as chips under replies and in ticket details; tapping a chip or any localhost or network server link in chat opens Browser.

## Phone and Desktop

The browser bar shows the address, which you can tap, and a `...` menu. The menu has **Back**, **Forward**, **Reload**, **Copy address** and **Open in Safari**. For a dev server, **Copy address** gives the address on your computer, like `http://localhost:5173`, and **Open in Safari** is missing because Safari [can't open the page](#sites-on-your-network). **New** clears the page and shows running or recent sites. The menu also switches between two layouts and sets the desktop screen size:

- **Phone** loads the mobile layout.
- **Desktop** gives the page a desktop screen, 1440 × 900 unless you pick 1280 × 800 or 1920 × 1080 under **Screen**. The phone remembers the last size picked. The whole screen shows first; pinch or double tap to zoom in up to 100%. Zoomed in, a drag moves around the screen and then scrolls the page at its edge, a map in the corner shows where you are, and **Fit** shows the whole screen again. Swiping doesn't go back while zoomed in, so panning can't leave the page by accident.

Pages open in the layout you picked last. To open one site in the other layout, long-press it in the Browser list.

Load failures show an error message, and HTTP error responses appear in a top banner.

## Sites on your network

Visor detects web servers listening on your computer, including worktree servers and managed proxy hosts, and proxies each on your computer's network hostname at its own port when free, like `https://visor-mac.local:5173`. A server on a port below 1024, like a managed proxy host on port 80, gets a free port of its own instead. Each site keeps its own origin so sign-in, cookies, redirects, and live reload work normally.

- Turn on [Share on this network](/docs/install/signing-in/#reach-visor-from-your-phone) so the phone can reach your computer.
- Allow Local Network access when iOS asks. If you turned it down, these sites don't load, and the error page has **Open Settings** to change it.
- Only the Visor app can open these addresses. Opening a site uses a 1-minute one-time ticket that signs the app in to every site on that instance or linked instance for 12 hours, or until you sign out of Visor. Copied URLs and Safari are rejected, Visor never forwards its own sign-in to the site, and only the sites' own pages can open live connections to them.
- Stopping a dev server removes its address.
- Visor never exposes its own ports or the desktop app's browser debugging port.

When a page calls another local server like `http://localhost:3000` or a `.localhost` proxy name, the app routes the request to that server's network address while keeping original CORS and cookie rules.
