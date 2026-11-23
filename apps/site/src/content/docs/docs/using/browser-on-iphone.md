---
title: Browser on iPhone
description: Open your dev servers and other web pages in the iPhone app, in their phone or desktop layout.
---

The iPhone app opens the web servers running on your computer, and any other web page, inside the app. Your phone can't reach `localhost` on your computer, so Visor gives each running dev server an address on your network that the phone can open.

## The Browser list

Open **Browser** from the slide-out or the command palette, or pin it to the tab bar like Code or Terminal. The list shows:

- Running dev servers first, each with the conversation whose worktree started it. APIs a conversation's worktree runs are left out, since you don't open them in a browser. A server Visor finds on its own is listed even when it's an API, because Visor can't tell.
- Servers a conversation started that have stopped, dimmed and marked **Stopped**. They open again once the server runs.
- Pages you opened recently, which the phone remembers.

Type or paste any address to open a page that isn't on the list, like a site on the web.

In a conversation whose worktree runs a dev server, the server shows as a chip under the reply, and in the ticket's details beside its Jira and GitHub buttons, named for its service. Tap it to open the site. A link in a chat or a ticket to one of these servers, at its own address on your computer or on your network, opens in Browser too.

## Phone and Desktop

A site opens under the app's own controls: back, forward, the address and a **Phone** / **Desktop** switch. Tap the address to type another and open it in the same place. **New** clears the address for typing and lists the running and recent sites below it.

- **Phone** shows the site's own mobile layout.
- **Desktop** asks for the desktop version and lays the page out at desktop width, scaled to fit the screen. Pinch to zoom in.

The **⋯** menu has **New**, the same switch, **Reload**, **Copy address** and **Open in Safari**.

When a page fails to load, the app says why instead of showing a blank page. An error status from the site shows in a banner above its page.

## Sites on your network

Visor finds the web servers listening on your computer, like the dev servers your worktrees start, and the names its managed proxy gives them. For each one, APIs included, Visor listens on your computer's network name, at the dev server's own port when it's free there, and passes requests on to the server. Each site gets its own address, like `https://visor-mac.local:5173`, so its sign-in, cookies, redirects and live reload work as they do on your computer.

- [Share on this network](/docs/install/signing-in/#reach-visor-from-your-phone) has to be on. Without it the phone can't reach your computer.
- Only the app opens these addresses. Each time you open a site, Visor gives the app an address with a one-time ticket that's good for a minute. Opening it signs the app in to every site that Visor instance serves, for 12 hours. This works the same for a linked instance's sites. Anything else gets "Open this site from Visor on this device to sign in to it." That includes a copied address and Safari. Visor never passes its sign-in on to the site, and a site can't set it.
- When a dev server stops, its address goes with it.
- Visor never offers its own ports or the desktop app's browser debugging port.

A page can call another server by its address on your computer, like an API at `http://localhost:3000` or a proxy name ending in `.localhost`. The app sends that call to the server's address on your network. The server's CORS rules apply as they would to the page's own address on your computer, and its cookies work the same way.
