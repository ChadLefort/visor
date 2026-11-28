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

Browsers and phones sign in with a username and a 12 to 128 character password, set during step 1 of setup (**Sign in from your phone**) or later in Settings, Account (**Change password**). Password setup and change fields show an advisory strength meter; Visor still only enforces length.

Check **Keep me signed in** on the sign-in form for a persistent 30-day session cookie. Leave it unchecked for a short-lived browser session cookie that expires after 24 hours or when the browser closes. Local desktop device sign-in is separate and stays automatic on trusted computers.

| Message                                                       | What it means                                                               |
| ------------------------------------------------------------- | --------------------------------------------------------------------------- |
| Invalid username or password.                                 | Check both. The username is the one setup or `bun run owner:setup` created. |
| Too many attempts. Try again in a minute.                     | Sign-in is rate-limited. Wait a minute.                                     |
| Authentication is temporarily unavailable. Try again shortly. | The backend couldn't check the password. Try again, then check logs.        |
| Connection failed                                             | The browser can't reach the backend. Check that it's running.               |

Changing your password signs out other password sessions while keeping device sign-in. If you forget it, stop the backend with `visor durable stop` and run `visor auth reset-password` (or `bun run owner:reset-password`) on its machine. See [password recovery](/docs/settings/machines/#change-or-recover-the-password) for details.

## Two-factor authentication, passkeys and SSO

Configure extra sign-in methods in Settings, Account:

- **Two-factor authentication (2FA).** Requires a password first. Scan the QR code in an authenticator app, confirm with a 6-digit code, and save your backup codes. Checking **Trust this browser for 30 days** (or **Trust this iPhone for 30 days** on iOS) skips the 2FA prompt on that device for 30 days.
- **Passkeys.** Register hardware keys or platform authenticators (Touch ID, Windows Hello) in Settings, Account, then use **Sign in with passkey** on the login page. Passkeys require device user verification (biometrics or a PIN) and a hostname (`localhost` or a domain name, not an IP address like `127.0.0.1`). A passkey is already two factors (the device and your biometrics or PIN), so signing in with one doesn't ask for your 2FA code.
- **Single sign-on (OIDC).** Pick a preset (Authentik, Authelia, Pocket ID, Keycloak, Zitadel, Okta, Google, GitHub, Microsoft or Custom), copy the redirect URI into your identity provider, save your issuer and client details, and click **Connect and link account**. Microsoft Entra requires a concrete tenant GUID issuer URL rather than `/common/`. Visor binds SSO strictly to your single owner account (never creating extra users or matching unverified emails), shows the provider's icon and brand colors on the sign-in button, and always keeps your local password available as a fallback. Signing in with SSO doesn't ask for your Visor 2FA code either, so require MFA at your identity provider.

## Settings, Account

**Sign-in** shows password status, device sign-in status, 2FA, passkeys, OIDC linking and your active session type. Don't click **Turn off device sign-in** unless a password is set. To reset a forgotten password, stop the backend with `visor durable stop` and run `visor auth reset-password` (or `bun run owner:reset-password`). To clear 2FA, passkeys and OIDC or restore local access after a lockout, stop the backend and run `visor auth recover` (or `bun run auth recover`) on the machine.

## Signing out

The top bar's sign-out button ends this browser or app window's Visor session (unlike the browser pane's **Sign out of this browser**, which only clears website logins inside the pane).

Signing out of the iPhone app ends its session on the server too and clears its unsent drafts. Signing out clears browser-local drafts and history (unsent review drafts, stashed composer text, recent chat folders, browser pane address history and open Code files) and removes that device's push notification subscription. It keeps comment snippets and UI preferences (theme, layout, keys, editor). Backend data (chats, tickets, settings and memory) stays untouched.

## Reach Visor from your phone

Visor listens only on `127.0.0.1` until shared, and sharing requires a password:

1. Set a password in Settings, Account.
2. Enable **Share on this network** in Settings, Instances.
3. Click **Add a phone** and scan the QR code to trust Visor's certificate ([Add a phone](/docs/settings/instances/#add-a-phone)).
4. Open Visor from your home screen and sign in with your password.

For the native iPhone app, turn on **iPhone notifications** in Settings on your leading instance. For Safari Web Push instead, add Visor to the Home Screen first. See [notifications](/docs/settings/instances/#notifications) for how linked machines route alerts. Device sign-in never works over the network.

To reach Visor away from home, keep it behind a private VPN such as **WireGuard** or **Tailscale** rather than exposing it directly or through a public reverse proxy (see [Use your own address](/docs/settings/instances/#use-your-own-address)).
