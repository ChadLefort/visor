---
title: Servers
description: Beszel's systems and their busiest containers as cards on the wall frame.
---

With [Beszel](/docs/connect/beszel/) connected, add **Server** cards (one per system) and a **Busiest containers** card to any [wall frame](/docs/frame/overview/) tab in the [Screens editor](/docs/frame/screens/). Beszel's token stays on Visor while the frame receives only metrics.

![A Servers tab with Center the cards on: three server cards, enrichment, chamber-19 and turret-farm, each up with its CPU, memory and disk](../../../../assets/screenshots/frame-servers.webp)

- **Server card.** Shows status, uptime and side-by-side CPU, memory and disk when small. At 3+ tall meters stack, 4+ tall adds sizes, 5+ wide and 4+ tall adds network, temperature and containers, and 5+ tall adds OS. New cards default to the next unshown system, changeable under **System**.
- **Busiest containers.** Lists the busiest containers across all systems with each host name.
- **Detail view.** Tap a server card to view live CPU, memory, disk and swap plus 1-hour CPU, memory, network and disk I/O charts, and a temperature chart when Beszel reports temperatures.

Down systems, disks past 90% and unhealthy containers also appear in [Needs you](/docs/frame/today/#what-a-tap-can-do), where you can dismiss them.
