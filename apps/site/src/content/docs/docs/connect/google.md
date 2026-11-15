---
title: Google and Google Calendar
description: Give Visor's agent its own Google account for Gmail, Calendar and Drive, and show its calendars in Visor.
---

The Google connector gives the bot its own Google account, separate from yours, through the Google Workspace CLI (`gws`). Chats without a project can then read and send its mail, read and add calendar events and use its Drive. Calendar shows every calendar that account can see, including any you share with it.

Configure it under **Bot**, **Connectors**, **Google**. Like every connector, it belongs to this instance.

## Before you start

- A Google account for the agent. Share your own calendar with it if you want your events in Visor.
- The `gws` CLI on the machine running Visor's backend: `brew install googleworkspace-cli`.

## Connect

1. On any computer with a browser, sign in as the agent:

   ```sh
   gws auth login -s gmail,calendar,drive
   ```

2. Print the login:

   ```sh
   gws auth export --unmasked
   ```

3. In Visor, open Bot, Connectors, Google and paste the output into **Login**. It looks like `{"type": "authorized_user", …}`, with a client ID, client secret and refresh token.
4. Choose **Save changes**.

On a headless machine, open the sign-in link on another device. Its final `localhost` address won't load there; run `curl` with that address on the machine to finish signing in.

The card then says "Signed in as" the agent's account and lists the services it granted, like gmail, calendar, drive. Visor never shows the saved login again: the field says "Saved. Paste a new one to replace it."

Visor turns the saved login into short-lived access tokens and passes only those to `gws`. The `google_workspace` tool refuses `gws auth` and `gws config`, and a sandboxed chat can use it for mail, calendar, tasks and contacts, without files. An ordinary chat isn't sandboxed and has a shell, so if you also signed `gws` in on this machine yourself, an agent can run it there like any other program.

## Calendar

With Google connected, Calendar shows the events from every calendar the agent's account sees, each with a Google mark in the legend. Selecting one shows its details with **Open in Google Calendar** and **Do with an agent**. Visor adds events to Google calendars the agent can write to, but doesn't change or delete them.

Settings, Calendars lists each Google calendar with a **Show** switch, and says which are read-only. **New events go to** picks where a new event goes by default: Visor, or a Google calendar the agent's account can add to. See [to-dos and calendar](/docs/using/planning/#google-calendars).

![Calendar's month view for March 2036, with today's hourly triage run, release go/no-go, standup and incident review in the agenda beside it, and agent runs and team events across the month](../../../../assets/screenshots/calendar.webp)

## Disconnect

Choose **Disconnect** on the Google card, then **Save changes**. **Keep it** undoes it before you save.

## When it fails

| Message                                                                       | What to do                                                                       |
| ----------------------------------------------------------------------------- | -------------------------------------------------------------------------------- |
| Install the Google Workspace CLI (gws) on this machine first.                 | `brew install googleworkspace-cli` on the machine running the backend.           |
| Paste what `gws auth export --unmasked` prints for the agent's Google account | The pasted text isn't a full login. Export it again and paste all of it.         |
| Google turned down the saved login                                            | The login was revoked or expired. Sign in with `gws auth login` again and paste. |
| Google did not answer.                                                        | Check the machine's network, then try again.                                     |

If Google ends the login after seven days, your Google Cloud app is in Testing. Publish it to production in the Google Cloud console.
