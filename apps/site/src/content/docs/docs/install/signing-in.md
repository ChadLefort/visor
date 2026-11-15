---
title: Signing in and local trust
description: How the desktop app signs in with this machine's device key, when you need a password, and how to reach Visor from your phone.
---

Visor has one owner: you. Every way in signs in as that owner, either with this machine's device key or with your password.

## Device sign-in

The desktop app signs in with a device key that belongs to this machine and your user account on it. There's no sign-in page. The key lives in `~/.config/visor/credentials/`, and it only works for the profile it was made for, on the machine it was made on.

When you run from source on macOS, `bun run dev --open` uses the same key to open http://127.0.0.1:3141 already signed in. On Linux, a browser always signs in with a password, which `bun run setup` asks for on a new profile.

A profile copied from another machine doesn't carry that machine's key. `bun run setup` asks you to trust the new machine as the owner's device and backs up the database first.

## Password sign-in

Browsers and phones sign in with a username and password. Set the password on setup's first step, under **Sign in from your phone**, or later in Settings, Account, **Change password**. It must be 12 to 128 characters.

The sign-in page asks for **Username** and **Password**. What it can say:

| Message                                                       | What it means                                                               |
| ------------------------------------------------------------- | --------------------------------------------------------------------------- |
| Invalid username or password.                                 | Check both. The username is the one setup or `bun run owner:setup` created. |
| Too many attempts. Try again in a minute.                     | Sign-in is rate-limited. Wait a minute.                                     |
| Authentication is temporarily unavailable. Try again shortly. | The backend couldn't check the password. Try again, then check logs.        |
| Connection failed                                             | The browser can't reach the backend. Check that it's running.               |

Changing the password signs out other password sessions but keeps device sign-in. If you forget it, see [password recovery](/docs/settings/machines/#change-or-recover-the-password).

## Settings, Account

**Sign-in** shows whether a password is configured, whether device sign-in is on for this app, and how you're signed in now. **Device sign-in** has **Turn off device sign-in**. Don't turn it off without a password. Visor warns that you may lose access, and you'd need `bun run owner:reset-password` on the machine to get back in.

## Signing out

The sign-out button in the top bar ends this browser's or app window's session with Visor. It is not the browser pane's **Sign out of this browser**, which signs the pane out of websites.

Signing out also removes what Visor kept in that one browser, so the next person to use it doesn't find it:

- review drafts and comments you hadn't sent;
- text stashed in the composer;
- the folders you recently started chats in;
- the browser pane's address history;
- which files the Code view had open.

It turns notifications off for that device and removes its push subscription, so a phone you signed out of stops getting chat summaries and reminders.

It keeps your comment snippets, and how the app looks and is laid out: theme, layout, keys and editor settings. Nothing on the backend changes. Chats, tickets, settings and memory are all there when you sign in again, on this device or any other.

## Reach Visor from your phone

Visor listens only on 127.0.0.1 until you share it. Sharing needs a password and a certificate:

1. Set a password in Settings, Account.
2. Create a certificate for a name like `visor.local`, and trust its CA on the phone. [LAN sharing](/docs/settings/instances/#share-over-lan) has the commands.
3. Restart the desktop app, which shares on every start once a password and certificate exist, or run `bun run backend:share` from a checkout.
4. On the phone, open https://visor.local:3141 and sign in with your password.

On iPhone, add Visor to the Home Screen from Safari to get notifications. See [phone notifications](/docs/settings/instances/#phone-notifications).

Other devices always sign in with the password. Device sign-in never crosses the network. Without a password, sharing refuses with "Configure an owner password before enabling network access."
