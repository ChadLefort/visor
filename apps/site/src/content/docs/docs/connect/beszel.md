---
title: Beszel
description: Watch your servers in Visor and on the wall frame, from a Beszel hub.
---

Connect Beszel in **Settings**, **Home lab** to monitor your servers in Visor's **Servers** view and on a paired [wall frame](/docs/frame/servers/). Down systems and disks past 90% land in Needs you.

Visor polls Beszel's API once a minute from the backend using a PocketBase token. The token stays on the backend, while Beszel's own alerts keep working.

## Before you start

Beszel has no API keys of its own, so create a read-only PocketBase user and impersonation token at `/_/` on your hub's address:

1. In the **users** collection, add a user with an email, password and the **readonly** role.
2. In the **systems** collection, add that user to each system's **users**, or start the hub with `SHARE_ALL_SYSTEMS=true`.
3. Open the user record, choose **Impersonate** from its menu, and set a long duration in seconds, such as `315360000` (10 years). Copy the token.

Tokens cannot be renewed. They stop working when they expire or when the user's password changes. Beszel's page in Home lab shows the expiry date.

## Connect

1. Open **Settings**, **Home lab**, **Beszel**, or choose **Connect Beszel** in Servers. On iPhone, open **Settings**, **Connectors**, **Beszel**.
2. Enter your hub's browser URL in **Address**, such as `https://beszel.example.com`.
3. Paste the token into **API token** and choose **Connect**, or **Save** on iPhone.

Visor shows **Connected** with the visible system count and expiry date, and keeps the token in its database. To change either later, open it again and choose **Change**. A new address needs the token pasted again, because Visor never sends a saved token to a different hub.

## Servers

Switch between **Systems** and **Containers** in the **Servers** view. The Mac and iPhone apps also have [**VMs**](/docs/using/vms/) there.

- **Systems** shows each host's status, uptime, OS, network traffic, temperature and container count, and calls out unhealthy containers. A CPU sparkline covers **1 hour**, **24 hours** or **1 week**, with its peak. The CPU, memory and disk meters turn yellow at 80% and red at 90%. A banner above the cards links to any down system, disk at 80% or higher, or unhealthy container, and **Open Beszel** opens the hub.
- **Containers** lists every Docker or Podman container across your hosts with search, host filtering, quick filters (**Unhealthy**, **Updates**, **Stopped**) and sorting by CPU, memory, network, name or uptime.

Click a system card to open its details. In the Mac app they open beside the cards, or over them in a narrow window, and Escape closes them. They show:

- Current CPU, memory, disk, swap, extra filesystems (with byte usage when reported), GPUs and hardware temperature sensors, alongside kernel, systemd service and pending OS update summaries.
- CPU, memory, network, disk I/O, temperature, GPU and top-container CPU/memory charts over **1 hour**, **12 hours**, **24 hours**, **1 week** or **30 days**. Beszel stores 1-minute samples for the last hour, then averages over 10, 20, 120 and 480 minutes for longer ranges.
- Searchable, sortable containers list with health status, image, update indicators and published ports.

In the Mac app, double-click a container to open its inspector. In the web and iPhone apps, click or tap it. The inspector has:

- **Metrics.** Per-container CPU, memory and network history over **1 hour** to **30 days**.
- **Logs.** Searchable recent container stdout/stderr from Beszel (requires `CONTAINER_DETAILS` enabled on the hub, which is Beszel's default).
- **Inspect.** Structured runtime state, restart policy, Docker Compose project/service, ports, networks and mounts. Environment variables are never shown.

## Needs you

A down system, any watched disk past 90%, or an unhealthy container appears in Needs you on desktop and the frame, linking to the system's page. Dismissing it hides it until it clears and recurs, or until Visor restarts. Paused systems are ignored.

## On the frame

Add **Server** cards (one per system) and a **Busiest containers** card to any frame tab in Settings, Frame. See [the frame's Servers](/docs/frame/servers/).

## Disconnect

Open **Beszel** in Home lab, choose **Disconnect** and confirm. Visor deletes the hub address and token without touching Beszel.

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
