---
title: Instances and sharing on your network
description: Share Visor on your home network, set up a phone, find and link other Visors nearby, switch between instances and get notifications on an iPhone.
---

An instance is one Visor backend with its own profile, chats, crons, projects and connectors. Linked instances can [start chats on each other](/docs/using/agent-tools/#chats-on-other-instances), execute parts of a [split](/docs/using/orchestration/#runs-on-other-instances) and [sync todos and the calendar](#sync-todos-and-the-calendar).

## Share on this network

Turn on **Share on this network** in Settings, Instances so phones, browsers and other Visors on your LAN can reach this machine (for example `https://visor-m3.local:3141`). Remote visitors sign in with your password, so set one first, in Settings, Account in the web app or Settings, Authentication in the Mac app.

The **Network name** (**Name on the network** in the Mac app) defaults from your instance name (Mac M3 becomes `visor-m3.local`). You can edit the part between `visor-` and `.local` using up to 57 lowercase letters, numbers and hyphens. In the web app, a new name takes effect when you choose **Save changes**, and if another device already uses it, Visor suggests the next free one (`visor-m3-2`). In the Mac app, type only that part and press Return. If the name is taken, Visor says so and keeps the old one. A linked instance first gets a certificate for it from the group, so phones and browsers keep trusting it. If the group can't sign one yet, Visor keeps the old name and says so. An instance its group knows by this name keeps it while linked. To rename it, choose **Leave** on it under **Linked instances**, rename and save, then link it again from **Nearby** or with an invite code. Instances known by another address, like a reverse proxy's, can rename.

Settings also shows the active address and lets you copy it. That's your custom address, the group address or the `.local` name. Below it is the start of the fingerprint of the certificate authority behind the address, for comparing on another device. macOS advertises over Bonjour. Linux uses Avahi when `avahi-publish` is installed (`sudo apt install avahi-utils` on Debian/Ubuntu). Without Avahi, use local DNS. On Windows, **Connect to your network** appears below the switch until [WSL is on your network](/docs/install/windows/#reach-it-from-your-phone), and it installs Avahi too. When the machine switches networks, Visor re-advertises within 30 seconds. Sharing persists across restarts.

### Certificates

On first share, Visor generates a local certificate authority scoped strictly to `.local` names and private LAN addresses, keeping its private key inside your profile. Certificates auto-renew on name changes and 30 days before expiry, and [wall frames](/docs/frame/overview/) trust the authority automatically.

On a Mac, Safari and Chrome warn about Visor's addresses until the authority is in your login keychain. The Mac app doesn't add it. Open `http://127.0.0.1:3141` in a browser on that Mac, go to Settings, Instances and choose **Trust on this Mac**. macOS then asks for your password or Touch ID. If you turn sharing on from that page, Visor asks about trust first: **Continue** adds the authority, and **Not now** shares without it. Trusting a new authority removes any earlier one Visor added, and disabling sharing removes them all. Firefox maintains its own trust store and still warns once.

To use your own certificate (such as mkcert or a custom CA), place `visor.pem` and `visor-key.pem` in `~/.config/visor/credentials/tls/`. Visor uses that certificate's hostname, locks the network name field and skips the keychain trust prompt.

### Add a phone

With sharing on and Visor's own certificates active, **Add a phone** displays a one-time QR code valid for 10 minutes on the first device that scans it. The QR opens a plain HTTP setup page on port 3140 that serves only Visor's public CA certificate.

That page travels unencrypted, so another device on the network could swap what it serves. The dialog shows the start of the certificate's fingerprint under the QR code: when the phone asks you to trust the certificate, check that it shows the same one.

- **iPhone and iPad (Safari).** Tap **Download the profile** (also adds Visor to your Home Screen) and install it under Settings › General › VPN & Device Management. Then enable full trust under Settings › General › About › Certificate Trust Settings. Once trusted, the setup page enables **Open Visor**.
- **Android.** Download the certificate and install it as a CA certificate (usually Settings › Security › Install a certificate › CA certificate), then use Chrome's **Add to home screen**. Chrome trusts user CAs; Firefox for Android does not by default.

On an iPhone, **Open in the Visor app** on the setup page sets up the Visor iPhone app. There, a setup link or code first asks whether this is your Visor and shows its certificate's SHA-256 fingerprint. A phone signed in to another Visor stays signed in there until the new sign-in works. Links inside chats never pair the app. The app signs in over HTTPS only.

Sign in with your password once Visor opens. **Phones and browsers** (**Phones** in the Mac app) shows how many phones downloaded the certificate. A phone that trusts a linked group's CA trusts every instance in that group.

### Use your own address

In the web app, choose **Use my own address instead** to reach Visor through a reverse proxy (like nginx or SWAG) on your private network. The Mac app shows this address but can't change it. Enter the proxy's HTTPS address and forward traffic to port 3141 on this machine. Visor answers only for the name it shares under, so have the proxy send that name as the request's `Host` (`visor-m3.local:3141`) and `Origin` (`https://visor-m3.local:3141`) headers. Everyone behind the proxy shares Visor's limit of 10 sign-in attempts a minute, so limit attempts per client in the proxy. Visor still advertises its `.local` name for discovery while directing phones and linked Visors to your custom URL. Changes take effect when you choose **Save changes**, and **Go back to visor-m3.local** reverts.

You can set it while linked. The group keeps reaching the instance at the address it joined by, and clearing it goes back to that address. When that address is the proxy's, Settings shows it as the own address, and it stays while the instance is linked. Until it leaves and links again at the new address, its installed phone app opens the other instances as pages instead of inside itself. They allow framing only from the address the group knows it by. If an instance joined a group at an address other than its `.local` name, like the proxy's, it keeps that as its own address after it leaves. Phones, Nearby and single sign-on callbacks then don't fall back to the `.local` name.

:::caution[Keep Visor off the public internet]
We strongly recommend **not** exposing Visor directly to the public internet or through a publicly reachable reverse proxy; doing so is at your own risk. Visor has shell, file and connector access on your machine. For remote access away from home, keep Visor behind a private VPN such as **WireGuard** or **Tailscale** (and place any reverse proxy inside that private network).
:::

### From a checkout

Use `bun run backend:share` and `bun run backend:unshare` to manage sharing from a checkout. Without `--address`, Visor uses the machine's LAN IP. Pass `--hostname` to set the `.local` name, or `--certificate FILE --key FILE` to use your own certificate.

```sh
bun run backend:share --hostname visor-server.local
bun run backend:unshare
```

The Linux app also turns sharing on at startup when your own certificate files are in the profile, unless you turned sharing off. The Mac app doesn't, so turn on **Share on this network** yourself. If you later remove those files, Visor goes back to its own CA.

## Name and switch instances

[Link instances](#link-instances) to switch between them. Until an instance is linked, its web app can also list others by address, with **Add an instance** in Settings, Instances. Switch from the sidebar (at the top in the web app, at the bottom in the Mac app), from the Command Palette, or with **Option-Command-1-9** (**Alt+Shift+1-9** off macOS). On iPhone, you can also switch directly from the instance menu at the top of Home. In the Mac app, switching while Settings is open shows the other instance's settings.

Give each instance a distinct name and badge (a colored initial, a hardware icon like laptop/desktop/server, or an OS icon such as Apple, Windows, Ubuntu, Debian, Fedora, Arch, NixOS, Linux or Raspberry Pi). Sidebar and Needs you rows identify remote instances by their badge.

In the iPhone app's **Terminal** tab, each linked instance gets its own section under its badge, after the instance you're viewing, with its [Rex](/docs/using/conversations/#rex) sessions or why it has none. Touch and hold a section's header and drag it before or after another to put the instances in your own order, which the iPhone keeps. Tap a section's header to fold it, and use the filter at the top to show only instances that are online or have sessions, or only the instance you're viewing. Each section's **+** starts a Rex session or a window in one of its sessions on that instance, one of its agent CLIs, or a shell in its home directory. When Rex isn't running on an instance, its section offers that shell too.

Another instance's sessions, tabs and panes work as they do on the instance you're viewing. Touch and hold one to rename, split, move or close it, or swipe it left to rename or close it. Drag a session or tab before or after another to change its order in that instance's Rex.

Tapping a pane on another instance opens it in place, through that instance, without switching the app. Its terminal and chat view work as on the instance you're viewing. Tapping a Rex terminal's title pages through every instance's sessions in that same order, each under its instance's badge, and picking a pane on another instance opens it in place of the terminal you had. Rex hosts that don't run Visor aren't listed.

In the web app, the switcher shows online (green), offline or a problem (red) and checking (gray) states, rechecking whenever opened. The Mac app writes the state beside each instance, lists the one you're viewing first and doesn't let you pick one that's offline. Its switcher and Go menu follow instances as they join or leave the group.

The web app, installed or in a browser tab, keeps the same-site instances you've visited loaded, and pauses each one until you return. Switching back doesn't reload the page or lose your place. Instances only allow framing from listed peers on the same site (such as two subdomains under one domain), and require signing in once. An instance on another site, as two `.local` names are, is opened as a page instead; in the installed iPhone app it may show in a Safari sheet over the app. In a browser tab the address bar keeps the first instance's address, so reloading goes back to it.

Run any cron or Discord bot on only one instance to avoid duplicate replies.

## Nearby

**Nearby** lists other Visors sharing on the same LAN that aren't already in your group. If none appear, enable **Share on this network** on the other machine.

Any device on the network can announce itself under any name, so each row also shows its `.local` address and the start of its certificate fingerprint. Compare both with what that Visor shows under its own **Share on this network** before you link it. Two rows with the same name are two different announcements, and only one of them is yours. A Visor that shares through its own address is listed by that address, with its `.local` name beside it. Linking reaches it at the `.local` name and checks its certificate there against the fingerprint shown. The group then knows it by its own address, so instances that all sit behind one proxy domain stay on that domain. The code only matches when that Visor goes by the address its row shows. Both Visors need this version or later for it to be listed. Otherwise, link it with an invite code.

## Link instances

Linking syncs your name and photo, password, keybindings, Vim mode, theme, Show thinking and instance list. Each instance writes synced themes and sidebar layouts into the `appearance` section of its [`config.json`](/docs/install/data/#settings-in-your-dotfiles). Chats, crons, projects, workflows, models, connectors and the [clone directory](/docs/using/orchestration/#the-clone-directory) are stored on each instance and aren't copied to the others.

:::caution[Link only machines that are yours]
A linked instance acts as you. On any other instance in the group, it can sign you in without your password, start and continue chats, also in its [VMs](/docs/using/vms/#start-a-chat-in-a-vm-from-another-chat), start runs and commands, there too, and restart or update Visor. It can also send notifications to your devices and change the settings above, your password included. Link only Visors you run yourself, and treat one linked machine being compromised as all of them being compromised.
:::

Linked instances trade settings only while they run the same version of linking. After an update that changes it, each instance reports which one needs updating until all of them run the new version.

### With a matching code

Both instances need **Share on this network** on, with Visor's own certificates.

1. On either instance, click **Link** beside the other under Nearby. It shows a six-digit code.
2. The other one, the peer, shows "Mac M3 wants to link" with a code in its Mac app, in every Visor tab signed in to it, and as a notification on your phone.
3. Check that both show the same code, then confirm on both, in either order: **Codes match** on the first instance, **Approve** on the peer. If the codes differ, or you didn't start it, press **Deny** on the peer or **Cancel** on the first instance; either ends it on both.

Who joins whom depends on which of them is in a group already, and both screens say it before you confirm:

- **Neither is.** The peer joins the first instance, which starts the group and leads it.
- **The first instance is.** The peer joins that group.
- **The peer is.** The first instance joins the peer's group. Linking a new machine from its own screen works this way.
- **Both are, in different groups.** Groups don't merge. Choose **Leave** on one of the two, then link again.

The one that joins takes the group's password. Visor works the code out from both certificate authorities, both addresses, who joins whom and random numbers each side picked, so a device in between that changes any of them makes the codes differ. The group's invite is sent only after you confirm on both, over a connection that checks the other side's certificate. A Visor takes one link request at a time, so press **Done** before you link the next machine. A request ends after three minutes; start again from Nearby. Both Visors need the same version of linking. If one is older, Visor says which one to update.

Linked instances trust each other's certificates automatically, and the joining instance adopts the group's CA so phones trusting one instance trust all of them.

### With an invite code

For instances on different networks or behind reverse proxies:

1. Set **This instance's address** (**This Visor's address** in the Mac app) under Settings, Instances on each machine to the HTTPS URL other peers can reach.
2. On the leader, choose **Or start a group here** and copy the one-time invite code (expires after 10 minutes). In the Mac app, choose **Make an invite code** beside **Start a group here**.
3. Paste the code on each joining instance and choose **Join**.

Joining instances adopt the group's settings and keep local values where the group has none. An invite made on any member works: that member asks the leader to add the new instance, so the leader has to be reachable.

### The group's certificate authority

The instance that starts a group holds the group's CA (even if it uses custom certificate files). All peers sharing with Visor's own certificates adopt certificates from that CA, migrating automatically within minutes of running a compatible version. Devices or Home Assistant pairings that trusted a peer's previous standalone CA must re-trust it via **Add a phone**, [**Trust on this Mac**](#certificates) or re-pairing.

The CA stays with its holder if leadership moves. If the holder leaves the group, the leader's own CA becomes the group's. Each remaining peer then shows a notice in Settings, Instances with the new holder and both fingerprints. The peer takes certificates from the new CA only once you choose **Take the new certificates** there. Check the fingerprint against the one the holder shows [in its own Settings](#share-on-this-network) first. Phones and Macs keep trusting the old CA until you remove its profile or trust the new one. When the instance that held it is no longer yours, remove the old profile from your phones.

An instance reached through its own address gets a group certificate for one `.local` name, the network name it shares under, and no other.

### Check linked instances

Run `bun run instances:check` from a checkout (or `visor durable instances` with the Mac app) to inspect every linked peer without modifying state or printing keys. It reports each peer's address, reachability, certificate status, whether it accepts this instance's signed calls, version, sharing mode and nearby Visors. Run it on each machine when troubleshooting connectivity; update any peer flagged as running an older Visor.

Offline peers keep working on their local copies and reconcile when the leader returns (newest change wins per setting). Use **Make it lead** to transfer leadership, or **Leave** / **Remove** to exit a group. The iPhone app doesn't have these.

Only the leader changes who is in the group and who leads, so **Make it lead** and **Remove** need the leader online, from whichever instance you press them on. **Leave** works without the leader. The leader itself can't leave while others are in the group, so use **Make it lead** on another instance first. If the leader is gone for good, leave the group on each remaining instance and link them again.

A removed instance is refused by every other instance from that moment. If it was offline when you removed it, it still shows the group until you choose **Leave** on it. It keeps what it already synced, including your password hash, so change your password after removing a machine you no longer control.

Keep the clocks of linked machines set automatically. An instance more than a minute off is refused by the others. Switching to a linked instance from the sidebar, Command Palette, Go menu or a notification signs you in automatically and returns to the page you were last viewing there. An instance added while a Visor app is open shows in its switcher and opens in the window at once without restarting.

## Let VMs use your instances

An agent in a [VM](/docs/using/vms/) can normally reach only what's in that VM. Turn on **Let VMs use your instances** to let it start work on this computer, on the instances linked to it and in your other VMs. It's off at first, and the switch shows only where Visor can use VMs. It covers the VMs on this computer alone and isn't synced, so each instance decides for its own VMs. Only you can change it, since agents have no tool for it.

:::caution[This lets work leave the VM]
An agent in a VM can then start chats, runs and commands on this computer and your linked instances, outside the VM. A command it starts there runs with your files and logins, without asking you first. If a web page or an issue misleads the agent, that reaches outside the VM too. Visor reads which repositories a VM has from the VM's own folder, so that check guards against mistakes, not against a VM that has been taken over. Leave this off if your VMs are there to keep untrusted work away from your computer.
:::

While it's on:

- A VM learns the names of the places it can use, but not their addresses, folders or keys.
- Visor on this computer checks every request against its own records. A VM can only ask for its own chats, about repositories it works on, and can only follow or stop work it started.
- A chat or run that the VM starts keeps to its own worktree, unless you asked for that chat yourself in the VM's chat.
- One VM can have eight requests open at a time, and start or send 20 pieces of work in ten minutes. Work that has gone from VM to VM three times stops there until you ask for more.
- The VM that crons without a project share can't use any of it.

When you turn it off, no VM can start anything outside or send more messages there. Work already under way goes on and still reports back, and you can still stop it.

## Sync todos and the calendar

Settings, Instances provides two group-wide switches, **Sync todos** and **Sync the calendar** (both off by default). Toggling either applies to every instance in the group.

When enabled, peers keep full copies of group todos or Visor calendar events and sync through the leader. An edit goes to the other instances as you make it. Newest edits win, deletions stay deleted, and an instance that was offline catches up once it can be reached again. Enabling sync merges existing lists without deleting duplicates; disabling it leaves each instance with its current copy. Google Calendar and Home Assistant calendars aren't synced here.

- **Reminders.** Only the leader sends notifications for synced todos and events. If the leader goes offline, peers queue due reminders. They fire them once the leader is back and hands the lead on with **Make it lead**, or if sync is turned off. A queued todo reminder fires only while the todo is open, and an event's only up to 5 minutes past its start. When the original leader recovers, peers drop their queued reminders. A powered-off leader doesn't backfill missed reminders.
- **Versions.** Peers reject unreadable records from newer Visor versions without blocking older ones, and reject records from newer link protocol versions outright. Keep all instances on the same version.
- **Linked work.** Moving a synced event updates one-time schedules attached to it across every peer. A todo [started as a workflow](/docs/using/planning/#start-a-todo) syncs across peers, while its staged work stays on the originating instance (linked via an instance chip).

## Update all instances

When a [new version](/docs/settings/settings/#new-versions) is out, press **Update all** in the message about it or in Settings, Instances. The instances update one at a time, and the one you're on goes last. Each row has a bar and says what that instance is doing: waiting, downloading (with a percentage), unpacking, installing or done, or why it couldn't update.

You can close Settings while it runs. The instance you started it from does the work, not the page. At the end, a message says **Update successful**, or names the instances that aren't on the latest version yet.

- **One that fails** keeps its old version, and the rest go on.
- **One that doesn't come back** within 15 minutes ends the update, so the others keep the version that works.
- **One that is updating its own group** isn't interrupted. It updates itself when it's done with the others.
- **One that is away** is skipped. Press **Update all** again when it's back.
- **One you have to update there** says so. That's Visor from a Linux package or a DMG, and any Visor from before 0.3.0, which couldn't do this yet. For a Linux package, **Copy command** copies what to run on that computer.

A linked instance can only tell another to get the latest release. It can't name a version, an address or a command. Every machine asks GitHub itself which release is the latest, and checks what it downloads.

## Restart backends

Settings, Instances lets you **Restart backend** per peer or **Restart all backends** across the group after confirming the affected devices.

Group restarts run sequentially, waiting for each backend to come back online and restarting your current instance last. Unreachable or unsupported devices are skipped. Keep Settings open until the restart completes; running conversations recover automatically. Development and demo servers don't support remote restart.

On the iPhone app, Settings, Linked instances shows each member's status under its name. Swipe a member, or touch and hold it, for **Restart backend**. **Restart all backends** restarts the group one at a time, the Visor the app shows last. Keep the app open until it finishes.

## Recover an offline instance

Once loaded online, the installed web app displays a recovery page if its backend is unreachable, returns a gateway error or doesn't respond within 8 seconds. It caches only saved instance names, addresses and the last viewed path, never pages, chats, credentials or API responses.

**Retry this instance** preserves the original URL. The recovery page probes other saved instances (5-second timeout) and enables links to reachable ones (which may require sign-in). Conversations stay on their own instance and no edits are queued offline.

If the home app loads but a remembered remote instance hangs, connection controls appear after 12 seconds and offer **Retry this instance**, **Return to home instance** and reachable peers. Installed app updates wait until all open windows close instead of forcing a reload.

## Notifications

In a linked group, every machine forwards its alerts to the leading instance, and the leader delivers them to your subscribed phones and browsers. You only subscribe to the leader, not each machine one by one. Every alert carries the name of the machine it came from. The iPhone Live Activity shows runs from every machine in the group, each named with the machine it runs on, and its Stop, Approve and Open act on that machine. It also shows coding agents working or waiting on you in the Rex panes of the Visor the app signs in to, and Open goes to the pane.

- **Visor iPhone app.** It isn't out yet (TestFlight soon), so until then add the web app to the Home Screen and use Web Push. For the app, turn on **iPhone notifications** in Settings, Notifications on the leader, in its web app, the Mac app or the iPhone app. It starts off. On a follower, all three show which leader handles delivery and disable the switch so you configure it in one place. The app's icon shows how many things need you. Each alert carries the count, encrypted with it, and when only the count changes your Visor sends the phone a silent update.
  - **The relay.** Self-hosted servers don't have an Apple Developer push key, so alerts go through Visor's Cloudflare Worker relay at `visor.chadlefort.com/push`, which signs the request and hands it to Apple. The relay keeps invocation logging off, stores nothing and limits how fast any one caller or phone can be sent to. Set `VISOR_APNS_RELAY_URL=""` on a server to disable it, and its **iPhone notifications** switch shows disabled.
  - **What the relay and Apple can read.** Your server encrypts each alert for your phone. The relay and Apple see only "Open Visor to see what's new.", your device token and an id that tells repeats of the same alert apart without saying what it's about. The phone shows the real alert once it decrypts it. Visor masks what looks like a token, key or password before any of it leaves your machine, on every route including Web Push.
  - **Live Activities.** These can't be encrypted, so the relay and Apple can read what one shows. That's chat and ticket titles, stages, what the first run is doing or needs, and the name and address of the linked machine a run is on. For a Rex pane with an agent in it, it's also the pane's title, agent and directory name. Your server signs each run in it for your phone, and the phone's Stop and Approve buttons act only on a run whose signature checks out.
  - **Which phones get alerts.** The app proves to the relay with Apple's App Attest that it's the genuine Visor app on a real device. The relay sends nothing to a phone that hasn't, so the iPhone Simulator and devices without App Attest get no notifications. What the relay gives your phone for this lasts 30 days, and the app gets a new one after a week, so a Visor you stopped using can't keep notifying you for long. If you haven't opened the app by then, your Visor wakes it in the background, at most once a day, to get the new one. Notifications keep working without opening the app.
  - Your server encrypts each alert with a key only that phone holds. The app opens a conversation, follows a link or runs **Approve**, **Reply**, **Stop** and terminal answers only for an alert it could decrypt that is less than a day old. Anything else just opens the app.
  - Every button on an alert needs the phone unlocked first. **Approve** names the stage it showed and a terminal answer names the prompt it showed, so an old alert cannot approve something that came later.
  - Signing out of the app removes the phone from your server and stops it listening for alerts.
- **Visor Mac app.** Choose **Allow alerts** under **This Mac** in Settings, Notifications, or click **System alerts** in the bell menu. Alerts show while the app is running, also with its window closed.
- **Web Push in a browser or Safari Home Screen app.** Turn on **System alerts** from the bell menu or Settings, Notifications on each browser where you want alerts. On iPhone without the native app, add Visor to the Home Screen from Safari first, because iOS only allows Web Push in Home Screen web apps. Alerts go through your browser's own push service (Google for Chrome, Mozilla for Firefox, Apple for Safari, Microsoft for Edge), with the same masking.

Subscribed devices get alerts even when Visor is closed. Settings, Notifications lists the browsers and phones subscribed on the leader, each with **Remove**, or shows which leader a follower forwards to.

Visor alerts you for ticket approvals and completions, chat replies, model fallbacks, calendar reminders and due todos. The iPhone app also alerts you when a Rex terminal pane asks a question, waits for tool approval or finishes a turn. The web doesn't, since it has no page for a pane. A Rex alert's Allow, Deny, option and reply buttons answer only the prompt the alert showed: when the pane has moved on to another prompt, the iPhone says so and types nothing. An alert for a pane whose prompt Visor couldn't read only opens the pane. See [where notifications show](/docs/using/planning/#where-notifications-show) for desktop and reminder details. Visor skips an alert when:

- Home Assistant already spoke the reply back to you.
- The chat is linked to a Discord DM or thread while Discord is connected, including cron posts, heartbeats and autonomous turns, unless Discord failed to post the last reply.
- The conversation or Rex pane is already open and visible on any device, including one on another machine in the group that the iPhone app has open.
- You're at a Mac, meaning you've used its keyboard, mouse or trackpad in the last 5 minutes, whatever app is in front, and something on that Mac tells you instead. A Rex alert waits while Rex is open on the Mac the pane runs on and you're at it, since Rex tells you itself. Any other alert, from any machine in the group, waits while that Mac's Visor desktop app is open with notifications on and allowed. The desktop app shows the whole group's alerts, each naming the machine it came from. A Live Activity waits to start while you're at any Mac in the group, and starts within about 30 seconds of you leaving it if the work is still running. Coming back doesn't end one already showing. A Mac that stops answering counts as away, and only a Mac can tell, so being at a Linux or Windows machine never holds alerts back.
