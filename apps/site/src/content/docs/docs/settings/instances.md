---
title: Instances and LAN sharing
description: Share Visor with your phone over the local network, switch between instances, link them and get notifications on an iPhone.
---

An instance is one Visor backend with its own profile. Each keeps its own chats, crons, projects and connectors, even when linked to others. Linked instances can also [start chats for each other](/docs/using/agent-tools/#chats-on-other-instances), run the parts of a [split](/docs/using/orchestration/#runs-on-other-instances) and [share todos and the calendar](#sync-todos-and-the-calendar).

## Share over LAN

Set a password in Settings, Account before sharing. Other devices always sign in with it.

Create a certificate once with [mkcert](https://github.com/FiloSottile/mkcert). `mkcert -install` adds a local CA to your trust stores, so run it deliberately. Trust that CA on the phone too.

```sh
mkdir -m 700 ~/.config/visor/credentials/tls
mkcert -install
(umask 077; mkcert \
  -cert-file ~/.config/visor/credentials/tls/visor.pem \
  -key-file ~/.config/visor/credentials/tls/visor-key.pem \
  visor.local 10.0.1.20)
```

From a checkout, share with the computer's LAN address and certificate, and stop sharing with `backend:unshare`:

```sh
bun run backend:share \
  --address 10.0.1.20 \
  --certificate ~/.config/visor/credentials/tls/visor.pem \
  --key ~/.config/visor/credentials/tls/visor-key.pem \
  --hostname visor.local
bun run backend:unshare
```

The desktop app shares on every start, using those default certificate files and the computer's LAN address. Without a password or certificate it stays local and logs why.

On macOS, other devices can open `https://visor.local:3141` while Visor runs. Linux doesn't advertise the name, and sharing only answers to that hostname, not the IP address. Publish it with Avahi and leave the command running:

```sh
avahi-publish -a -R visor.local 10.0.1.20
```

Or map the name to the address in each device's hosts file or your local DNS, then open the same address.

## Name and switch instances

Add other instances under Settings, Instances, then use the switcher at the top of the sidebar.

Give this instance a name and badge, and add badges for the others. A badge can be a color with the name's first letter, a machine icon such as laptop, desktop or server, or a system icon such as Apple, Ubuntu, Debian, Fedora, Arch, NixOS, Linux or Raspberry Pi.

Give this instance a short name of up to 5 characters, like M3. Tight rows, like the sidebar's and Needs you's, show it after the badge, so two instances with the same badge still read apart. Left empty, it's the name's last word when that's 5 characters or fewer, otherwise the name's first 5 characters.

The switcher shows green online, red offline and gray checking dots, with status labels for screen readers. Unreachable instances stay listed but can't be selected. Opening the dropdown checks them again. A connection failure doesn't prove that Local Network permission was denied.

In the desktop app, **This Mac** stays first so the window can return to its own backend. The app reads the instance list at startup.

A phone's installed app shows the selected instance full screen. Each instance only lets listed instances frame it, and only from the same site, such as two names under one domain. Sign in to the other instance there once.

Run a cron or Discord bot on only one instance. Two instances using the same bot answer each message twice.

## Link instances

Linking shares your name and photo, password, keys and Vim mode, theme, Mac window appearance and instance list. Chats, crons, projects, workflows, models and connectors stay on each instance. So does the [clone folder](/docs/using/orchestration/#the-clone-folder), which only that instance's owner sets. Another instance only ever makes Visor clone a repository into it, for a run it sends.

1. Under Settings, Instances, fill in **This instance's address** on each instance: the HTTPS address the others can reach, such as its reverse proxy address.
2. On the instance that should lead, choose **Or start a group here** and copy its invite code.
3. Paste the code on each joining instance and choose **Join**.

An invite works once and expires after ten minutes. A joining instance takes the group's settings and keeps its own wherever the group has none.

Each instance keeps a copy and works on its own while the leader is away. Changes settle when it returns, with the latest change to each setting winning. Any instance can become leader with **Make it lead**. Other members can **Leave** or be removed with **Remove**.

Switching to a linked instance from the sidebar opens it signed in. Restart the Mac app to pick up a new window appearance or instance list.

## Sync todos and the calendar

Settings, Instances has two switches for a linked group, **Sync todos** and **Sync the calendar**. Both start off, so a group can share one and not the other. A switch is the group's, so turning it on or off on one instance changes it on every one.

With a switch on, every linked instance keeps a full copy of the group's todos, or of its Visor calendar events, and trades changes through the leader about every half minute. The newest edit to a todo or event wins. A deleted one stays deleted, even when an instance that was away still has an older copy. An instance that's offline keeps working on its copy, and its changes settle when it returns. Google Calendar needs nothing, since it's already the same everywhere. Home Assistant calendars aren't synced either.

Turning a switch on combines every instance's list. Nothing is deleted, so a todo made on two instances shows twice until you remove one. Turning it off leaves each instance with the copy it has.

Only the leader sends reminders for synced todos and events, on phones, in the Mac app and in the browser, so you don't hear about one from every instance. A reminder that comes due while the leader isn't answering waits on the other instances. Choose **Make it lead** on one of them, or turn the switch off, and Visor sends what waited, however late. It sends a todo's reminder as long as the todo is still open, and an event's until five minutes after the event starts. Once a leader answers again, what waited is that leader's, and the others drop it. A leader that was switched off doesn't catch up on reminders that came due meanwhile, the same as an instance that isn't linked.

An instance that can't read a synced todo or event, such as one from a newer version of Visor, refuses it. That version isn't sent to it again, so it never holds up the rest. Records from a newer link version are refused outright. Update every instance to the same version.

An event moved on one instance moves the schedules set to run once beside it on every instance, as moving it locally does.

A todo [started as a workflow](/docs/using/planning/#back-a-todo-with-agent-work) syncs too, but its staged work stays on the instance that started it. Other instances show a chip naming that instance, which opens it signed in.

## Restart backends

Settings, Instances offers **Restart backend** on each linked member and **Restart all backends** for the group. The confirmation lists the affected devices.

Restarts run one at a time. Visor waits for each new backend to answer before going on, and restarts the instance you're using last. It reports unreachable or unsupported devices as skipped.

Keep Settings open until a group restart finishes. Running conversations recover on their own. Development and demo servers don't offer restart.

## Recover an offline instance

Once the installed web app has loaded online, it can show a recovery page if its server is unreachable, returns a gateway error or takes more than eight seconds to answer.

It doesn't cache pages, chats, credentials or API responses. The browser keeps only the latest saved instance names and addresses beside the last page you viewed.

**Retry this instance** keeps the original chat or task address. The page checks other saved instances from this device, with a five second limit. Only reachable ones have active links. Opening one may need a sign-in.

Conversations stay on their own instance. No changes are queued or replayed.

If the home app loads but its remembered remote instance doesn't, connection controls appear while loading. After twelve seconds without an answer, they offer Retry, a return home and other reachable instances.

Open windows of the installed app must close before an update takes over. Visor never forces a reload while work is open.

## Phone notifications

On iPhone:

1. Open the instance in Safari and add it to the Home Screen.
2. Open it from the Home Screen. iOS only lets Home Screen apps receive notifications.
3. Turn notifications on with the bell.

Each subscribed browser or phone gets notifications even while the app is closed. Settings, Notifications shows the device count.

Visor notifies when tickets need you or finish, when chats reply, at a calendar event's reminder and when a todo comes due. See [where notifications show](/docs/using/planning/#where-notifications-show). It holds back notifications for:

- Replies Home Assistant spoke back to you.
- While Discord is connected, any chat a Discord DM or thread talks to, since Discord notifies separately: a chat you started there, a cron's post and the heartbeat's message, including later turns Visor adds on its own. A chat whose last reply Discord couldn't post notifies again.
- A conversation open and in view on any device.
- This instance's phone notifications while its desktop app is in front. Other instances still notify.

Linked instances send notifications through their leader. Subscribe the phone on that instance to cover the group. Notices from other instances include their names, and tapping one opens its instance.
