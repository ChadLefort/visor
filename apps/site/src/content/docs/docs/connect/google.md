---
title: Google and Google Calendar
description: Give Visor's agent its own Google account for Gmail, Calendar and Drive, and show its calendars in Visor.
---

Connect a dedicated Google account for the agent under **Bot**, **Connectors**, **Google** using the Google Workspace CLI (`gws`). Chats without a project can then read and send its mail, manage calendar events and access Drive. Visor's Calendar shows every calendar that account can see, including calendars you share with it.

Like all connectors, Google belongs to this instance. The iPhone app shows its status under **Settings**, **Connectors** but can't set it up.

## Before you start

- A dedicated Google account for the agent. Share your calendar with it if you want your events in Visor.
- `gws` installed on the backend machine (`brew install googleworkspace-cli`).

## Connect

1. Sign in as the agent on a machine with a browser:

   ```sh
   gws auth login -s gmail,calendar,drive
   ```

2. Export the credentials:

   ```sh
   gws auth export --unmasked
   ```

3. Open **Bot**, **Connectors**, **Google**, paste the JSON output (`{"type": "authorized_user", ...}`) into **Login**, and choose **Save changes**.

On a headless machine, open the sign-in link on another device, then `curl` the final `localhost` callback URL on the headless machine to finish.

Visor stores the login without showing it again and exchanges it for short-lived access tokens passed to `gws`. The `google_workspace` tool blocks `gws auth` and `gws config`. Sandboxed chats can use mail, calendar, tasks and contacts without file access. Unsandboxed chats have shell access and can run any local `gws` login you configured yourself.

## Calendar

Calendar displays events from every Google calendar the agent can see. Selecting an event offers **Open in Google Calendar** and **Do with an agent**. Visor can create events on writable Google calendars, but does not edit or delete them.

In Settings, Calendars, each calendar has its own switch, and the one at the top of the **Google** group covers them all. Use **New events go to** to choose whether new events default to Visor or a writable Google calendar. See [todos and calendar](/docs/using/planning/#google-calendars).

![Calendar's month view for March 2036, with today's hourly triage run, release go/no-go, standup and incident review in the agenda beside it, and agent runs and team events across the month](../../../../assets/screenshots/calendar.webp)

## Disconnect

Choose **Disconnect** on the Google card, then **Save changes**. **Keep it** cancels before saving.

## When it fails

| Problem               | What to do                                                                           |
| --------------------- | ------------------------------------------------------------------------------------ |
| `gws` not installed   | Run `brew install googleworkspace-cli` on the backend machine.                       |
| Invalid login JSON    | Re-run `gws auth export --unmasked` and paste the full output.                       |
| Login rejected        | The login was revoked or expired. Run `gws auth login` again and paste a new export. |
| Google did not answer | Check the backend machine's network and retry.                                       |

If Google revokes the login after seven days, your Google Cloud app is still in Testing mode. Publish it to production in the Google Cloud console.
