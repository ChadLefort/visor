---
title: Signing in and local trust
description: How the desktop app signs in with this machine's device key, when you need a password, and how to reach Visor from your phone.
---

Visor has a single owner account, accessed either with this machine's device key or with your password.

## Device sign-in

The desktop app signs in automatically using a per-machine device key in `~/.config/visor/credentials/` tied to your user account and profile.

When running from source on macOS, `bun run dev --open` uses that key to open `http://127.0.0.1:3141` signed in. On Linux, browsers always require the password created by `bun run setup`.

A device key works only on the machine that made it, so a copied profile asks for its password, even when its key was copied along. Set a password before you copy it ([Move to another machine](/docs/install/data/#move-to-another-machine)).

## Password sign-in

Browsers and phones sign in with a username and a 12 to 128 character password, set during step 1 of setup (**Sign in from your phone**) or later in Settings, Account. In the Mac app, the password is in Settings, Authentication. On the web, the password fields show a strength meter, but Visor only enforces the length.

**Keep me signed in** on the sign-in form is checked by default and keeps a 30-day session cookie. Uncheck it for a short-lived browser session cookie that expires after 24 hours or when the browser closes. Local desktop device sign-in is separate and stays automatic on trusted computers.

| Message                                                       | What it means                                                               |
| ------------------------------------------------------------- | --------------------------------------------------------------------------- |
| Invalid username or password.                                 | Check both. The username is the one setup or `bun run owner:setup` created. |
| Set a password first                                          | Visor has no password yet. Set one on the computer it runs on.              |
| Too many attempts. Try again in a minute.                     | Sign-in is rate-limited. Wait a minute.                                     |
| Authentication is temporarily unavailable. Try again shortly. | The backend couldn't check the password. Try again, then check logs.        |
| Connection failed                                             | The browser can't reach the backend. Check that it's running.               |

Changing your password signs out every other session (password, passkey and single sign-on alike), forgets browsers trusted to skip two-factor codes and removes every [MCP client](/docs/using/agent-tools/#let-another-agent-in), while keeping device sign-in. Notifications stop on every phone and browser until it signs in again, except in the browser you change it in, and [dev servers opened on a phone](/docs/using/browser-on-iphone/) ask for a sign-in again. Resetting it offline does the same. Passkeys and a linked identity provider stay, so remove any you don't recognize. If you forget it, reset it on the machine Visor runs on, as [password recovery](/docs/settings/machines/#change-or-recover-the-password) describes.

## Two-factor authentication, passkeys and SSO

Set these up in a browser or the Linux app. In Settings, Account, click **Manage 2FA, passkeys and SSO** under **Additional sign-in methods**. The Mac app shows them in Settings, Authentication, with buttons that open Visor in your browser to set them up.

- **Two-factor authentication (2FA).** Requires a password first. Scan the QR code in an authenticator app, confirm with a 6-digit code, and save your backup codes. Turning 2FA on signs out your other browsers, which signed in before a code was asked for. Each code works once, so wait for the next one if Visor says a code was already used. **Trust this browser for 30 days** (**Trust this iPhone for 30 days** or **Trust this Mac for 30 days** in the apps) is on by default and skips the 2FA prompt on that device. Turn it off on a device that isn't yours. Changing your password or turning 2FA off ends that early.
- **Passkeys.** Requires a password first. Register hardware keys or platform authenticators (Touch ID, Windows Hello) by typing your current password, then use **Sign in with passkey** on the login page. Passkeys require device user verification, meaning biometrics or a PIN. They also need an address Visor is set up to answer at by name, which is `localhost`, its shared `.local` name or [your own address](/docs/settings/instances/#use-your-own-address). An IP address like `127.0.0.1` never works. A passkey works only at the address it was added on, and the button shows only there. A passkey is already two factors (the device and your biometrics or PIN), so signing in with one doesn't ask for your 2FA code. The iPhone app offers **Sign in with a passkey** too. It opens Visor's passkey page at the first address passkeys work on other than `localhost`, so use a passkey added at that address.
- **Single sign-on (OIDC).** Pick a preset: Authentik, Authelia, Pocket ID, Keycloak, Zitadel, Okta, Google, GitHub, Microsoft or Custom. Copy the redirect URI into your identity provider, enter your issuer and client details, click **Save settings**, then **Connect & link account**. Requires a password first, and saving or linking asks for your current password. The issuer must be an `https` address unless the provider runs on the same machine. Microsoft Entra requires a concrete tenant GUID issuer URL rather than `/common/`. Visor ties SSO to your one owner account. It never creates extra users or matches unverified emails. The sign-in button has the provider's icon and brand colors, and your local password keeps working as a fallback. The sign-in button shows only at the address your identity provider sends you back to (the redirect URI's), and the iPhone app moves there by itself. Signing in with SSO doesn't ask for your Visor 2FA code either, so require MFA at your identity provider.

## Sign-in settings

On the web, **Sign-in** in Settings, Account shows password status, device sign-in status and your active session type. The Mac app shows them in Settings, Authentication. Don't turn off device sign-in unless a password is set. Once off, it can't be turned back on. That's **Turn off device sign-in** on the web, and **Turn off…** beside **Sign in without a password** in the Mac app. To reset a forgotten password, clear 2FA, passkeys or single sign-on, or get back in after a lockout, follow [password recovery](/docs/settings/machines/#change-or-recover-the-password) on the machine Visor runs on.

## Signing out

**Sign out** in Settings, Account ends this browser or app window's Visor session (unlike the browser pane's **Sign out of this browser**, which only clears website logins inside the pane). The web has it in the top bar too.

Signing out of the iPhone app ends its session on the server too and clears its unsent drafts. Signing out clears browser-local drafts and history (unsent review drafts, stashed composer text, recent chat directories, browser pane address history and open Code files) and removes that device's push notification subscription. It keeps comment snippets and UI preferences (theme, layout, keys, editor). Backend data (chats, tickets, settings and memory) stays untouched.

## Reach Visor from your phone

Visor listens only on `127.0.0.1` until shared. Sharing requires a password, and Visor refuses to start if it is set to answer beyond this machine at a plain `http` address:

1. Set a password in Settings, Account (Settings, Authentication in the Mac app).
2. Enable **Share on this network** in Settings, Instances.
3. Click **Add a phone** and scan the QR code to trust Visor's certificate ([Add a phone](/docs/settings/instances/#add-a-phone)).
4. Open Visor from your home screen and sign in with your password.

On Windows, Visor is in WSL, which isn't on your network by default. After step 2, choose **Connect to your network** below the switch ([what that does](/docs/install/windows/#reach-it-from-your-phone)).

The iPhone app isn't out yet (TestFlight soon), so until then add the web app to the Home Screen, which also gets notifications. In the iPhone app, turn on **iPhone notifications** in Settings, Notifications on your leading instance, on the web or in the app. See [notifications](/docs/settings/instances/#notifications) for how linked machines route alerts. Device sign-in never works over the network: Visor ignores its cookie on any request that didn't come from this machine.

To reach Visor away from home, keep it behind a private VPN such as **WireGuard** or **Tailscale** rather than exposing it directly or through a public reverse proxy (see [Use your own address](/docs/settings/instances/#use-your-own-address)).
