---
title: Signing in and local trust
description: How the desktop app signs in with this machine's device key, when you need a password, and how to reach Visor from your phone.
---

Visor has a single owner account, accessed either with this machine's device key or with your password.

## Device sign-in

The desktop app signs in automatically using a per-machine device key in `~/.config/visor/credentials/` tied to your user account and profile.

When running from source on macOS, `bun run dev --open` uses that key to open `http://127.0.0.1:3141` signed in. On Linux, browsers always require the password created by `bun run setup`.

Copied profiles don't carry another machine's device key. Running `bun run setup` backs up the database and prompts to trust the new machine.

## Password sign-in

Browsers and phones sign in with a username and a 12 to 128 character password, set during step 1 of setup (**Sign in from your phone**) or later in Settings, Account (**Change password**).

| Message                                                       | What it means                                                               |
| ------------------------------------------------------------- | --------------------------------------------------------------------------- |
| Invalid username or password.                                 | Check both. The username is the one setup or `bun run owner:setup` created. |
| Too many attempts. Try again in a minute.                     | Sign-in is rate-limited. Wait a minute.                                     |
| Authentication is temporarily unavailable. Try again shortly. | The backend couldn't check the password. Try again, then check logs.        |
| Connection failed                                             | The browser can't reach the backend. Check that it's running.               |

Changing your password signs out other password sessions while keeping device sign-in. See [password recovery](/docs/settings/machines/#change-or-recover-the-password) if you forget it.

## Settings, Account

**Sign-in** shows password status, device sign-in status and your active session type. Don't click **Turn off device sign-in** unless a password is set, or you'll need `bun run owner:reset-password` on the machine to recover access.

## Signing out

The top bar's sign-out button ends this browser or app window's Visor session (unlike the browser pane's **Sign out of this browser**, which only clears website logins inside the pane).

Signing out clears browser-local drafts and history (unsent review drafts, stashed composer text, recent chat folders, browser pane address history and open Code files) and removes that device's push notification subscription. It keeps comment snippets and UI preferences (theme, layout, keys, editor). Backend data (chats, tickets, settings and memory) stays untouched.

## Reach Visor from your phone

Visor listens only on `127.0.0.1` until shared, and sharing requires a password:

1. Set a password in Settings, Account.
2. Enable **Share on this network** in Settings, Instances.
3. Click **Add a phone** and scan the QR code to trust Visor's certificate ([Add a phone](/docs/settings/instances/#add-a-phone)).
4. Open Visor from your home screen and sign in with your password.

On iPhone, add Visor to the Home Screen from Safari to receive notifications ([phone notifications](/docs/settings/instances/#phone-notifications)). Device sign-in never works over the network.

To reach Visor away from home, keep it behind a private VPN such as **WireGuard** or **Tailscale** rather than exposing it directly or through a public reverse proxy (see [Use your own address](/docs/settings/instances/#use-your-own-address)).
