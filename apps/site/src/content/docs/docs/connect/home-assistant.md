---
title: Home Assistant
description: Let Visor read and control Home Assistant, show its calendars, and talk to its voice assistants.
---

Connect Home Assistant under **Bot**, **Connectors**, **Home Assistant** so chats without a project can inspect entities and call services, Calendar displays Home Assistant calendars, and Home shows local weather. Connecting Home Assistant's voice assistants is a separate step under [voice](/docs/connect/voice/#connect-home-assistant-voice).

## Before you start

Create a long-lived access token in Home Assistant. Open your profile, go to the **Security** tab, and choose **Create token** under Long-lived access tokens. Copy it immediately because Home Assistant shows it once.

## Connect

1. Open **Bot**, **Connectors**, **Home Assistant**. On iPhone, open **Settings**, **Connectors**, **Home Assistant**.
2. Enter your Home Assistant URL in **Address**, such as `http://homeassistant.local:8123`.
3. Paste the token into **Access token** and choose **Connect**, or **Save** on iPhone.

Visor shows the connected location, version and voice status. To change either later, open it again and choose **Change**. A new address needs the token pasted again, because Visor never sends a saved token to a different server.

## What agents can do

Chats without a project, unless they're [sandboxed](/docs/using/agent-tools/), get the `home_assistant` tool to list entities, read states, and list or call services. It blocks code-executing services such as `shell_command` and `python_script` regardless of capitalization. Home Assistant voice requests run without confirmation. The voice assistant is told to ask first for locks, garage doors and alarms, but Visor doesn't enforce it. [Antigravity](/docs/connect/models/#antigravity) models never get that instruction, so choose another model for voice if yours can open something.

## Calendars and weather

Calendar shows Home Assistant's calendars as read-only and refreshes them at most every two minutes. Toggle individual calendars or all of them under Settings, Calendars. See [todos and calendar](/docs/using/planning/#home-assistant-calendars).

Home's greeting shows the weather from your first `weather.*` entity.

## On the wall frame

A [wall frame](/docs/frame/overview/) displays pinned devices on its [Home tab](/docs/frame/home/), along with [cameras and doorbell](/docs/frame/cameras/), [weather](/docs/frame/today/#weather) and [voice](/docs/frame/voice/). Visor proxies all requests so the token never reaches the frame.

## Disconnect

Open **Home Assistant** under Bot, Connectors, choose **Disconnect** and confirm. The iPhone app can't disconnect it. Disconnecting leaves **Voice** on, so turn it off there too if you no longer want Home Assistant to start chats.

## When it fails

| Problem                                   | What to do                                                          |
| ----------------------------------------- | ------------------------------------------------------------------- |
| Token rejected                            | Create a new long-lived access token and paste it.                  |
| No answer                                 | Confirm the address opens from the machine running Visor's backend. |
| Home Assistant redirected Visor elsewhere | Enter the final URL Home Assistant redirects to, including `https`. |
| Invalid address/token                     | Enter a full web URL and a token of at least 20 characters.         |

When Visor can't reach it, its row shows **Can't reach it** and the top of Connectors says why.
