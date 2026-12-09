---
title: Beszel
description: Watch your servers in Visor and on the wall frame, from a Beszel hub.
---

Connect Beszel under **Bot**, **Connectors** to monitor your servers in Visor's **Servers** view and on a paired [wall frame](/docs/frame/servers/). Down systems and disks past 90% land in Needs you.

Visor polls Beszel's API once a minute from the backend using a PocketBase token. The token stays on the backend, while Beszel's own alerts keep working.

## Before you start

Beszel has no API keys of its own, so create a read-only PocketBase user and impersonation token at `/_/` on your hub's address:

1. In the **users** collection, add a user with an email, password and the **readonly** role.
2. In the **systems** collection, add that user to each system's **users**, or start the hub with `SHARE_ALL_SYSTEMS=true`.
3. Open the user record, choose **Impersonate** from its menu, and set a long duration in seconds, such as `315360000` (10 years). Copy the token.

Tokens cannot be renewed. They stop working when they expire or when the user's password changes. Connectors shows the expiry date.

## Connect

1. Open **Bot**, **Connectors**, **Beszel**.
2. Enter your hub's browser URL in **Address**, such as `https://beszel.example.com`.
3. Paste the token into **API token** and choose **Save changes**.

Visor shows **Connected** with the visible system count and expiry date, and keeps the token in its database. Changing the address later requires pasting the token again, because Visor never sends a saved token to a different hub.

## Servers

Each system card shows status, uptime, OS, a CPU sparkline with peak (**1 hour**, **24 hours** or **1 week**), CPU/memory/disk meters (yellow at 80%, red at 90%), network traffic, temperature and running container count. A banner above the cards links to any down system or disk at 80% or higher, and **Open Beszel** opens the hub. The iPhone app's **Servers** page lists the same warnings above the systems, and tapping one opens that system.

Click a card to open its system page:

- Current CPU, memory, disk and swap usage.
- CPU, memory, network and disk I/O charts over **1 hour**, **12 hours**, **24 hours**, **1 week** or **30 days**. Beszel stores 1-minute samples for the last hour, then averages over 10, 20, 120 and 480 minutes for longer ranges.
- Containers ordered busiest first, with **Show all** for the full list.

## Needs you

A down system or any watched disk past 90% appears in Needs you on desktop and the frame, linking to the system's page. Dismissing it hides it until it clears and recurs, or until Visor restarts. Paused systems are ignored.

## On the frame

Add **Server** cards (one per system) and a **Busiest containers** card to any frame tab in Settings, Frame. See [the frame's Servers](/docs/frame/servers/).

## Disconnect

Choose **Disconnect**, then **Save changes**. Visor deletes the hub address and token without touching Beszel.

## When it fails

| Problem                            | What to do                                                          |
| ---------------------------------- | ------------------------------------------------------------------- |
| Beszel rejected the API token      | Check for typos or a changed password, then create a new token.     |
| API token expired                  | Create a new token with a longer duration.                          |
| Beszel did not answer              | Confirm the address opens from the machine running Visor's backend. |
| Beszel redirected Visor elsewhere  | Enter the final URL Beszel redirects to, including `https`.         |
| Beszel's API isn't at that address | Use the hub's root address, not an inner page.                      |
| Connected, 0 systems               | Add the user to each system, or set `SHARE_ALL_SYSTEMS=true`.       |

While Beszel is unreachable, Servers keeps showing the last readings with their age.
