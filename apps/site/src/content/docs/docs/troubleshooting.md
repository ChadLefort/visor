---
title: Troubleshooting
description: Common problems with installing, signing in, models, GitHub, Jira and connectors, with the messages Visor shows and what to do.
---

Start with the backend's log. A running backend writes `~/.config/visor/backend.log`. For more detail, set `VISOR_LOG_LEVEL=debug` in your shell profile and restart. When you run from source, logs go to the terminal. Visor never logs secrets or file contents.

## Visor won't open

**macOS says the app is damaged or can't be checked for malware.** Apple notarized Visor's downloads, so your copy isn't the one that was published. The download broke, or something changed it. [Check the download](/docs/install/macos/#check-the-download), and download it again if it doesn't match.

**"Visor could not start."** Another backend may already be using the profile, something else may hold port 3141, or the app's files are incomplete. Check for another Visor with `lsof -i :3141`, stop it with **Stop Backend** in the Visor menu or `bun run backend:stop` from a checkout, and open Visor again. Reinstall the app if it still fails.

**The window opens but stays on "Connection failed".** The backend isn't answering. Open Visor again, which starts it, or run `bun run backend:status` from a checkout. Check `backend.log` for why it stopped.

**Linked instances show as away, or Home Assistant or Beszel don't answer, while the internet works.** macOS isn't letting Visor reach your local network. In System Settings, Privacy & Security, Local Network, turn Visor on. If it's on and the trouble began after you quit and reopened Visor, choose **Restart Backend** from the Visor menu once. A backend that an older Visor or a checkout started doesn't have Visor's access. See [Local Network](/docs/settings/desktop/#local-network).

**macOS asks for permissions again after every build from source.** macOS sees each ad hoc signed build as a new app, so your approvals stay with the old one. A [local signing identity](/docs/install/from-source/#keep-macos-permissions-across-builds) keeps them. Downloads keep them through updates, since every release is signed with the same Developer ID. If a switch looks on but doesn't work, remove Visor from the list in System Settings with **−**, add it again, and choose **Check again** in Settings, macOS permissions.

## Tokens and your shell

**A token or variable you added to your shell isn't picked up.** This covers a new `JIRA_API_TOKEN`, a model provider's key, a changed `PATH` or a tool you just installed. Choose **Restart Backend** from the Visor menu, or choose **Stop Visor's backend** in Settings, Background and open Visor again. Quitting and reopening Visor doesn't apply it.

Here's why. Visor's backend is a separate program that keeps running after you quit the window, so crons, Discord and your other devices can still reach it. It read your shell once, when it started, the way a terminal does when it opens. Like a terminal that's already open, it doesn't see what you change afterwards. The Mac app also keeps a copy of that environment, so the next launch doesn't have to wait for your shell. Restarting the backend from the app throws that copy away and reads your shell fresh.

If Settings, Background says Visor couldn't read your shell, fix your shell profile first. See [your shell environment](/docs/settings/desktop/#your-shell-environment), which also says how to remove the copy Visor keeps in the Keychain.

## Signing in

| Message                                                       | What to do                                                                                                   |
| ------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| Invalid username or password.                                 | Check both. If you forgot the password, [reset it](/docs/settings/machines/#change-or-recover-the-password). |
| Too many attempts. Try again in a minute.                     | Wait a minute.                                                                                               |
| Authentication is temporarily unavailable. Try again shortly. | Try again, then check `backend.log`.                                                                         |
| Unexpected Host. Use PUBLIC_ORIGIN.                           | You opened Visor at an address it doesn't answer to. Use the address it shares under, like `visor-m3.local`. |
| Configure an owner password before enabling network access.   | Set a password in Settings, Account before sharing over your network.                                        |

A phone that can't load Visor's address, like https://visor-m3.local:3141, usually doesn't trust the certificate yet, or can't resolve the name. On iPhone, check that full trust is on in Settings › General › About › Certificate Trust Settings. Some older Android phones don't resolve `.local` names at all. See [Share on this network](/docs/settings/instances/#share-on-this-network).

## Sharing and linking

**"Taken by another device" under Network name.** Another device on the network answers to that name. Choose the name Visor offers, or another one.

**Settings says this machine can't advertise its name.** Linux needs Avahi. Install `avahi-utils`, or give the machine a name in your local DNS.

**Nearby shows nothing.** Turn on Share on this network on the other Visor too. A Wi-Fi network that keeps devices apart, as guest networks do, stops Bonjour and Avahi as well.

**The codes don't match when linking.** Cancel on both. Something between the two may be answering for the other instance. Try again, and link with an invite code if it keeps happening.

**"It is linked to a group already."** The other Visor is in a group. Remove it from that group, or choose **Leave** on it, then link again.

**"This setup link has ended."** The Add a phone code works once, for 10 minutes, on the first phone that opens it. Make a new one.

**"Visor's certificates in this profile can't be read."** The certificates Visor keeps in its profile are damaged. Visor won't make new ones over them, because your phones, Macs, frames and linked Visors trust the old ones. Restore a backup of `~/.config/visor`, then turn sharing on again.

**macOS asks for your password when sharing turns on or off.** Visor adds its certificate authority to your login keychain, and takes it back out, only with your permission. **Not now** shares without it.

## Models

**A model says Unavailable.** Its provider is signed out, no longer offers it, or refused it for your plan. Sign in again from setup's Models step, or pick another model. A refused model has **Try it again**. See [unavailable models](/docs/connect/models/#unavailable-models).

**Send says "Pick another model to send".** The chat's model is unavailable, and chats never switch models on their own. Pick another in the picker that opens.

**A cron says "Didn't run: no default model is set."** Pick a **Default model** in Settings, Models. A cron whose model and default are both unavailable stops with "Didn't run:" and both reasons.

**"Models unavailable." in Settings, Models.** Visor couldn't read Pi's model list. Choose **Retry**, then check `~/.pi/agent/models.json` for a mistake if you edited it.

**A sign-in fails with "Sign-in failed."** Choose **Try again**. For a ChatGPT image sign-in on another machine, paste the address the browser ends up on into the field Visor shows.

## GitHub

| Message                                                                                                             | What to do                                                                                                                     |
| ------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| GitHub couldn't find that pull request or repository. A private one the signed-in account can't see looks the same. | Check the number and the repository's name. For a private repository, check `gh auth status` names an account that can see it. |
| gh isn't signed in to GitHub, or its token was refused. Check `gh auth status`.                                     | Run `gh auth status`, and `gh auth login --web` if you're logged out.                                                          |
| GitHub is rate limiting this account. Try again in a few minutes.                                                   | Wait a few minutes. Another tool using the same account can use up its limit.                                                  |
| Couldn't reach GitHub. Check the network connection.                                                                | Check the backend's machine can reach github.com.                                                                              |
| GitHub read failed: _reason_, or GitHub said no: _reason_                                                           | The reason is GitHub's own. A refused change usually means your access or the pull request's state.                            |

If the GitHub page is missing from the rail, Visor can't find `gh`. Install it and choose **Check again** in setup's Tools step, or restart the backend. See [GitHub](/docs/connect/github/).

## Jira

| Message                                                                                     | What to do                                                                                                                                                        |
| ------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Set JIRA_API_TOKEN to use the Jira view.                                                    | Export `JIRA_API_TOKEN` in your shell profile, then choose **Restart Backend** from the Visor menu. Quitting the window isn't enough.                             |
| Jira read failed. Check JIRA_API_TOKEN and the jira CLI login.                              | Run `jira me`. Make sure the token is current and belongs to the CLI's login.                                                                                     |
| The Jira CLI couldn't read your assigned tickets. Run `jira me` to check it can reach Jira. | Run `jira me`, then `jira init` if it fails. If it works, check that the default board's Building statuses still exist in Jira.                                   |
| Visor can't find the Jira CLI, jira. Install it and run `jira init`.                        | Install it as in [Connect Jira](/docs/connect/jira/#install-and-sign-in-to-the-cli), then choose **Restart Backend** from the Visor menu so the backend finds it. |
| Jira didn't answer in time.                                                                 | The Jira CLI took more than 30 seconds. Try again, and check that Jira is up if it keeps happening.                                                               |
| Jira didn't accept that status change. Check the issue's workflow.                          | Your Jira workflow doesn't allow that move from the current status.                                                                                               |

**Jira isn't in the rail after you set up the CLI and the token.** The backend started before the token was in your shell. Choose **Restart Backend** from the Visor menu. See [tokens and your shell](#tokens-and-your-shell).

See [Jira](/docs/connect/jira/).

## Projects and worktrees

| Message                                                                                               | What to do                                                                       |
| ----------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------- |
| _Folder_ isn't a Git repository.                                                                      | Pick the repository's own folder, the one holding its `.git`.                    |
| Link a project to _key_ in Settings under Jira before its tickets can start.                          | Choose **Project** beside that key in Settings, Jira.                            |
| _Item_ already has _branch_ checked out in its worktree. Pick another branch, or remove _item_ first. | Another ticket or chat holds that branch. Use another, or remove the other item. |

## Connectors

| Message                                                                                      | What to do                                                                               |
| -------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------- |
| Home Assistant rejected the access token.                                                    | Make a new long-lived token in your Home Assistant profile.                              |
| Home Assistant did not answer.                                                               | Check the address opens from the machine running Visor.                                  |
| Install the Google Workspace CLI (gws) on this machine first.                                | `brew install googleworkspace-cli` on the backend's machine.                             |
| Google turned down the saved login                                                           | Sign in with `gws auth login` again and paste the new export.                            |
| Visor can't post in that Discord channel.                                                    | Give the bot permission to send messages and create threads there.                       |
| Visor can't hear yet: set up speech under Bot, Voice.                                        | Install ffmpeg and whisper.cpp and add `whisper.bin`. See [voice](/docs/connect/voice/). |
| Visor can't use the microphone. Allow it in System Settings, Privacy & Security, Microphone. | Turn Visor on in that list and record again.                                             |

## Chrome extension

| Message                                       | What to do                                                                              |
| --------------------------------------------- | --------------------------------------------------------------------------------------- |
| The connection code is invalid or expired.    | Generate a new code in Settings → Browser extension. Each works once, for five minutes. |
| Chrome didn't allow access to 127.0.0.1.      | Choose **Allow access to 127.0.0.1** again and approve Chrome's prompt.                 |
| Visor did not confirm the desktop connection. | Check the desktop app is open and its backend running, then **Connect**.                |

If a capture doesn't arrive, open the destination instance in the desktop app. A running backend alone can't receive it. See [the extension's troubleshooting](/docs/using/browser-extension/#troubleshooting).

## Still stuck

Run the [demo](/docs/install/from-source/#try-it-with-demo-data) to see whether a problem is your setup or Visor itself. Then open an issue on [GitHub](https://github.com/ChadLefort/visor/issues) with what you did, what you expected and the relevant lines from `backend.log`.
