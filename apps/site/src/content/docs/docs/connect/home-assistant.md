---
title: Home Assistant
description: Let Visor read and control Home Assistant, show its calendars, and talk to its voice assistants.
---

With Home Assistant connected, chats without a project can read states and call services, Calendar shows Home Assistant's calendars, and Home shows a line of weather. Home Assistant's voice assistants can also talk to Visor. That's a separate step, under [voice](/docs/connect/voice/#connect-home-assistant-voice).

Configure it under **Bot**, **Connectors**, **Home Assistant**.

## Before you start

Make a long-lived access token in Home Assistant: open your profile, go to the **Security** tab, and choose **Create token** at the bottom under Long-lived access tokens. Copy it now, because Home Assistant shows it once.

## Connect

1. In Visor, open Bot, Connectors, Home Assistant.
2. In **Address**, enter where Home Assistant opens in your browser, like `http://homeassistant.local:8123`.
3. Paste the token into **Access token**.
4. Choose **Save changes**.

The card then says "Connected to" your Home Assistant's location, with its version and whether voice is on. The Bot page's header shows **Home Assistant connected**.

Changing the address later needs the token again. Visor never sends a saved token to a different server.

## What agents can do

Chats without a project get a `home_assistant` tool that lists entities, reads states, lists services and calls them. It refuses services that run code, such as `shell_command` and `python_script`, however the name is capitalized. Spoken requests act on clear requests without asking, except locks, garage doors and alarms.

## Calendars and weather

Calendar shows the events from every Home Assistant calendar, read-only, with an orange house mark in the legend. Visor reads them again at most every two minutes. Settings, Calendars has a **Show** switch for each, and one that turns Home Assistant's calendars off together. See [to-dos and calendar](/docs/using/planning/#home-assistant-calendars).

Home's greeting shows the weather from your first `weather.*` entity, like "62° and partly cloudy".

## On the wall frame

A [wall frame](/docs/frame/overview/) shows the devices you pin to it on its [Home tab](/docs/frame/home/), with its [cameras and doorbell](/docs/frame/cameras/), the [weather](/docs/frame/today/#weather) and [voice](/docs/frame/voice/). Visor talks to Home Assistant for the frame, and its token never reaches the frame.

## Disconnect

Choose **Remove** under the access token, then **Save changes**. **Keep** undoes it before you save. **Turn off voice** removes only the voice key.

## When it fails

| Message                                                                                            | What to do                                                              |
| -------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------- |
| Home Assistant rejected the access token.                                                          | Make a new long-lived token and paste it.                               |
| Home Assistant did not answer.                                                                     | Check the address opens from the machine running Visor's backend.       |
| Provide the Home Assistant address and a long-lived access token from your Home Assistant profile. | The address must be a web address and the token at least 20 characters. |

The card says **Can't reach it** and the header **Can't reach Home Assistant** while it's unreachable.
