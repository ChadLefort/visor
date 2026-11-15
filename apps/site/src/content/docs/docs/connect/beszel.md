---
title: Beszel
description: Watch your servers in Visor and on the wall frame, from a Beszel hub.
---

With Beszel connected, **Servers** in the sidebar shows every system your Beszel hub reports. Each system gets a card with its CPU over the last hour, day or week and its CPU, memory and disk now, and a page with its charts and containers. A [wall frame](/docs/frame/servers/) paired with Visor can show the same systems as cards. A system that goes down, or a disk past 90%, lands in Needs you.

Visor's backend uses an API token to read the systems, their stats and their containers from Beszel's API once a minute. The token stays on the backend. Pages and the frame get only the numbers. Beszel's own alerts keep working as before.

Connect it under **Bot**, **Connectors**.

## Before you start

Beszel has no API keys of its own. PocketBase, which Beszel runs on, makes a token for a user that works like one. Make a user for Visor and a token for it in the hub's PocketBase admin, at `/_/` on the hub's address:

1. In the **users** collection, add a record with an email, a password and the role **readonly**. Visor only reads, so a read-only user is enough.
2. Beszel shows a user only the systems they belong to. In the **systems** collection, add the new user to each system's **users**, or start the hub with `SHARE_ALL_SYSTEMS=true` so every user sees every system.
3. Open the user's record, choose **Impersonate** from its menu, and give it a long duration in seconds, like `315360000` for ten years. Copy the token it makes.

The token can't be renewed. It stops working when it expires, or when the user's password changes. Connectors shows when it expires.

## Connect

1. In Visor, open **Bot**, **Connectors**, and find **Beszel**.
2. In **Address**, enter where Beszel opens in your browser, like `https://beszel.example.com`.
3. Paste the token into **API token**.
4. Choose **Save changes**.

Beszel then says **Connected**, with how many systems the user can see and until when the token works, and **Servers** goes to them. Visor keeps the token in its database and never sends it to a browser or a frame.

Changing the address later needs the token again. Visor never sends a saved token to a different hub.

## Servers

Each card shows the system's status and how long it's been up, its operating system, its CPU over the range you pick (**1 hour**, **24 hours** or **1 week**) with its peak, and meters for CPU, memory and disk. Its foot shows network both ways, the temperature Beszel shows on its dashboard and how many containers are running. A meter turns yellow at 80% and red at 90%. A note above the cards names any system that's down or any disk 80% full or more, with a link to it. **Open Beszel** opens the hub.

Choose a card to open the system's page. It shows:

- Its CPU, memory, disk and swap now.
- Charts of CPU, memory, network and disk reads and writes over **1 hour**, **12 hours**, **24 hours**, **1 week** or **30 days**, with the reading under the pointer.
- Its containers, busiest first, with their CPU, memory and network. **Show all** lists every container.

The ranges come from Beszel's own records. It keeps one a minute for the last hour, then averages over 10, 20, 120 and 480 minutes for the longer ranges, so the longer the range, the smoother the line.

## Needs you

A system Beszel reports as down, or a disk past 90% full, root or any other the agent watches, shows in Needs you on the desktop and on the frame, and opens its system's page. Dismiss it and it stays hidden until it clears and happens again, or until Visor restarts. A paused system doesn't count.

## On the frame

Add **Server** cards, one per system, and a **Busiest containers** card to any of the frame's tabs in Settings, Frame. See [the frame's Servers](/docs/frame/servers/).

## Disconnect

Choose **Disconnect**, then **Save changes**. Visor forgets the hub and the token. Beszel itself doesn't change.

## When it fails

| Message                                       | What to do                                                                   |
| --------------------------------------------- | ---------------------------------------------------------------------------- |
| Beszel didn't take the API token.             | It was mistyped, or the user's password changed. Make a new one.             |
| Beszel's API token expired on a date.         | Make a new one with a longer duration.                                       |
| Beszel did not answer.                        | Check the address opens from the machine running Visor's backend.            |
| Beszel redirected Visor elsewhere.            | Use the address Beszel finally opens at, with `https` if it redirects there. |
| Beszel's API isn't at that address. Check it. | Use the hub's own address, not a page inside it.                             |
| Connected, 0 systems                          | Add the user to the systems, or set `SHARE_ALL_SYSTEMS=true` on the hub.     |

While Beszel is away, Servers keeps showing the last readings and says how old they are.
