---
title: Instances and sharing on your network
description: Share Visor on your home network, set up a phone, find and link other Visors nearby, switch between instances and get notifications on an iPhone.
---

An instance is one Visor backend with its own profile. Each keeps its own chats, crons, projects and connectors, even when linked to others. Linked instances can also [start chats for each other](/docs/using/agent-tools/#chats-on-other-instances), run the parts of a [split](/docs/using/orchestration/#runs-on-other-instances) and [share todos and the calendar](#sync-todos-and-the-calendar).

## Share on this network

Settings, Instances has **Share on this network**. Turn it on and phones, browsers and other Visors on your home network can reach this machine at an address like `https://visor-m3.local:3141`. They still sign in with your password, so set one in Settings, Account first.

The **Network name** starts from the instance's name: Mac M3 becomes `visor-m3.local`. Only the part between `visor-` and `.local` can change. It takes up to 57 lower case letters, numbers and dashes. While you change it, Visor checks the network and shows the address the new name would give. When another device already answers to the name you typed, Visor offers the next free one, like `visor-m3-2`. A linked instance that its group knows by this name keeps it. Leave the group to change it. One the group knows by another address, like its reverse proxy's, can change the name and its own address. Its advert and certificate follow the new name.

The line under the name shows the address phones and other Visors use, with a button to copy it. That's your own address when you set one. Otherwise it's the address a linked group knows this instance by, or the network name's. On a Mac, Bonjour advertises it. On Linux, Visor advertises with Avahi when `avahi-publish` is installed. On Debian and Ubuntu, `sudo apt install avahi-utils` installs it. Without it, Settings says the name isn't advertised, and you'd give the machine a name in your local DNS instead. When the computer moves to another network, Visor shares again at its new address within half a minute.

Sharing stays on across restarts until you turn it off.

### Certificates

Visor makes its own certificate authority the first time you share, and issues this machine's certificate from it for the network name. The authority can only vouch for `.local` names and private network addresses, so even if its key leaked it couldn't vouch for any other website. Its private key stays in Visor's profile and never leaves it. Visor issues a new certificate when the name changes and a month before the old one ends. A [wall frame](/docs/frame/overview/) trusts the authority too, so it keeps working through both.

When you turn sharing on in the Mac app and this Mac doesn't trust Visor's authority yet, Visor explains what's next. Then macOS asks for your password or Touch ID to add the authority to your login keychain, so Safari and Chrome on this Mac open the address without a warning. **Not now** shares without it. Until this Mac trusts the authority, the Mac app shows a notice at the top of the section with **Trust on this Mac**. A browser that reaches this Mac by its network name doesn't show the notice, since only the Mac itself can ask its keychain. Turning sharing off takes the authority back out of the keychain. Firefox keeps its own certificates and still warns once.

Certificate files you put in the profile, from mkcert or your own CA, win over Visor's own. They go in `~/.config/visor/credentials/tls/visor.pem` and `visor-key.pem`. Visor then shares under the name the certificate was made for. The network name field shows that name and can't be changed, and there's no trust notice, since your files don't come from Visor's authority.

### Add a phone

With sharing on and Visor's own certificates, **Add a phone** shows a QR code. Scan it with the phone's camera. It opens a setup page over plain HTTP on port 3140, since the phone can't trust HTTPS yet. The page hands out only Visor's public certificate, and the code works once, for 10 minutes, on the first phone that opens it.

On iPhone and iPad, open it in Safari, then:

1. **Download the profile.** It also adds Visor to the home screen.
2. **Install it** in Settings › General › VPN & Device Management.
3. **Turn on full trust** in Settings › General › About › Certificate Trust Settings.

iOS doesn't let any page do steps 2 and 3 for you. The page tries Visor's HTTPS address quietly and turns on **Open Visor** once the phone trusts it.

On Android, download the certificate and install it as a CA certificate, usually in Settings › Security › Install a certificate › CA certificate. Android then says your network may be monitored, as it does for any certificate you add. Chrome trusts it. Firefox for Android doesn't by default. Then use Chrome's **Add to home screen**.

The phone signs in with your password when Visor opens. **Phones and browsers** counts the phones that downloaded the certificate. A phone that trusts a linked group's authority trusts every instance in the group.

### Use your own address

**Use my own address instead** is for a reverse proxy, like nginx or SWAG. Enter its HTTPS address, and Visor sends nearby Visors and new phones there. Visor still advertises the network name, so others can find this machine. Point the proxy at port 3141 on this machine. **Go back to visor-m3.local** clears it.

### From a checkout

`bun run backend:share` turns sharing on with Visor's own certificate, and `bun run backend:unshare` turns it off. Without `--address`, it uses the computer's LAN address. `--hostname visor-server.local` sets the network name. `--certificate FILE --key FILE` shares with your own certificate instead.

```sh
bun run backend:share --hostname visor-server.local
bun run backend:unshare
```

The desktop app shares on start when sharing was on, or when the profile has its own certificate files and you haven't turned sharing off. Once it has shared with your own files, it keeps sharing with Visor's own certificate if you move them away.

## Name and switch instances

Add other instances under Settings, Instances, then use the switcher at the top of the sidebar.

Give this instance a name and badge, and add badges for the others. A badge can be a color with the name's first letter, a machine icon such as laptop, desktop or server, or a system icon such as Apple, Ubuntu, Debian, Fedora, Arch, NixOS, Linux or Raspberry Pi.

Rows, like the sidebar's and Needs you's, show another instance by its badge. Hover it for the instance's full name. Give instances different badges so they read apart.

The switcher shows green online, red offline and gray checking dots, with status labels for screen readers. Unreachable instances stay listed but can't be selected. Opening the dropdown checks them again. A connection failure doesn't prove that Local Network permission was denied.

In the desktop app, **This Mac** stays first so the window can return to its own backend. The app reads the instance list at startup.

A phone's installed app shows the selected instance full screen. Each instance only lets listed instances frame it, and only from the same site, such as two names under one domain. Sign in to the other instance there once.

Run a cron or Discord bot on only one instance. Two instances using the same bot answer each message twice.

## Nearby

**Nearby** lists the other Visors sharing on this network, with their badges and network names. One that's already in your group is in Linked instances instead. When every Visor nearby is linked, Nearby says so. When none show, turn on Share on this network on the other one.

## Link instances

Linking shares your name and photo, password, keys and Vim mode, theme, Mac window appearance and instance list. Each instance writes the theme and sidebar layout it receives into the `appearance` section of its own [`config.json`](/docs/install/data/#settings-in-your-dotfiles). Chats, crons, projects, workflows, models and connectors stay on each instance. So does the [clone folder](/docs/using/orchestration/#the-clone-folder), which only that instance's owner sets. Another instance only ever makes Visor clone a repository into it, for a run it sends.

### With a matching code

On the instance that should lead, choose **Link** beside a Visor under Nearby. Both instances show the same six-digit code. The one you linked from shows it in a dialog. The other shows it in any Visor window open on it, and as a notification. Check the codes match, then confirm on both. The other one joins this one's group.

The code comes from both instances' certificate authorities and a random number each side picks, so a device pretending to be the other instance can't show a matching one. Once linked, the instances trust each other's certificates without installing anything. The one that joined takes its certificate from the group's authority, so a phone that trusts one instance trusts them all. An instance already in a group has to leave it before it can be linked this way.

### With an invite code

For an instance on another network or behind a reverse proxy:

1. Under Settings, Instances, fill in **This instance's address** on each instance. It's the HTTPS address the others can reach, such as its reverse proxy address. With sharing on, it starts as the shared address.
2. On the instance that should lead, choose **Or start a group here** and copy its invite code.
3. Paste the code on each joining instance and choose **Join**.

An invite works once and expires after ten minutes. A joining instance takes the group's settings and keeps its own wherever the group has none.

### The group's certificate authority

The instance that starts a group holds its certificate authority, even when it shares with your own certificate files. Every other instance that shares with Visor's own certificates takes its certificate from that authority, however it joined. A phone or Mac that trusts the group's authority trusts them all. An instance that had a certificate from its own authority moves over by itself within a few minutes of both running this version. A phone or Mac that trusted that instance's own authority then needs **Add a phone** or **Trust on this Mac** again, and so does Home Assistant's pairing.

The holder keeps the authority when another instance takes the lead. If it leaves the group, the leader holds a new one and the others move to it.

### Check linked instances

`bun run instances:check` from a checkout, or `visor durable instances` with the Mac app, checks every linked instance from this one. It reports each one's address, whether it answers, what its certificate checks out against, whether it takes this instance's link key, its version and how it shares, then the Visors nearby. It changes nothing and prints no keys. Run it on each instance when one can't reach another. An instance that "may run an older Visor" needs updating.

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
