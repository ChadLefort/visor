---
title: Troubleshooting
description: Common problems with installing, signing in, models, GitHub, Jira and connectors, with the messages Visor shows and what to do.
---

Check the backend log first at `~/.config/visor/backend.log` (or the terminal when running from source). For more detail, export `VISOR_LOG_LEVEL=debug` in your shell profile and restart the backend. Visor never logs secrets or file contents.

## Visor won't open

**macOS says the app is damaged or can't be checked for malware.** Release downloads are notarized by Apple, so your copy is corrupt or modified. [Check the download](/docs/install/macos/#check-the-download) and download it again if it fails.

**"Visor could not start."** Another backend is using the profile, another process holds port 3141 or the app bundle is incomplete. Check port 3141 with `lsof -i :3141`, stop any running backend (**Stop Backend** in the Visor menu or `bun run backend:stop`), and reopen Visor. Reinstall if it persists.

**The window opens but stays on "Connection failed".** The backend isn't responding. Reopen Visor to start it, or check `bun run backend:status` and `backend.log`.

**Linked instances show as away, or Home Assistant or Beszel don't answer, while the internet works.** macOS is blocking Local Network access. Enable Visor in System Settings, Privacy & Security, Local Network. If it's already enabled after updating or running from a checkout, choose **Restart Backend** from the Visor menu once. See [Local Network](/docs/settings/desktop/#local-network).

**macOS asks for permissions again after every build from source.** Ad hoc signed builds look like new apps to macOS. Set up a [local signing identity](/docs/install/from-source/#keep-macos-permissions-across-builds) to keep approvals across builds (release downloads already share a Developer ID). If a toggle appears on without working, remove Visor with `-` in System Settings, re-add it and click **Check again** in Settings, macOS permissions.

## Tokens and your shell

**A token or variable you added to your shell isn't picked up.** Choose **Restart Backend** from the Visor menu on a Mac. On Linux, choose **Stop Visor's backend** in Settings, Background, then reopen Visor. Quitting the window alone leaves the backend running.

The backend reads your shell once on startup, so restarting it from the app reads your shell fresh (covers `JIRA_API_TOKEN`, provider keys, `PATH` and newly installed CLIs). If Settings, Background on Linux or in [Visor.app](/docs/settings/desktop/) reports a shell read error, fix your shell profile first ([your shell environment](/docs/settings/desktop/#your-shell-environment)).

## Signing in

| Message                                                       | What to do                                                                                               |
| ------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| Invalid username or password.                                 | Check both. If forgotten, [reset the password](/docs/settings/machines/#change-or-recover-the-password). |
| Too many attempts. Try again in a minute.                     | Wait a minute.                                                                                           |
| Authentication is temporarily unavailable. Try again shortly. | Try again, then check `backend.log`.                                                                     |
| Unexpected Host. Use PUBLIC_ORIGIN.                           | Open Visor at the hostname it shares under, such as `visor-m3.local`.                                    |
| Configure an owner password before enabling network access.   | Set a password in Settings, Account before enabling sharing.                                             |

If a phone can't load `https://visor-m3.local:3141`, verify certificate trust or `.local` resolution. On iPhone, enable full trust under Settings › General › About › Certificate Trust Settings. Some older Android phones can't resolve `.local` hostnames. See [Share on this network](/docs/settings/instances/#share-on-this-network).

## Sharing and linking

**"Taken by another device" under Network name.** Pick Visor's suggested name or enter another.

**Settings says this machine can't advertise its name.** On Linux, install `avahi-utils` or configure local DNS.

**Nearby shows nothing.** Enable **Share on this network** on the other Visor. Guest Wi-Fi networks with client isolation block Bonjour and Avahi.

**The codes don't match when linking.** Cancel on both devices and retry, or link with an invite code if it repeats.

**"It is linked to a group already."** Remove the other Visor from its current group (or click **Leave** on it), then link again.

**"This setup link has ended."** **Add a phone** codes work once for 10 minutes on the first device that opens them. Generate a new one.

**"Visor's certificates in this profile can't be read."** Your profile's TLS files are damaged, and Visor won't overwrite them because paired devices trust them. Restore `~/.config/visor` from a backup and re-enable sharing.

**macOS asks for your password when sharing turns on or off.** macOS requires approval to add or remove Visor's CA in your login keychain. Choose **Not now** to share without trusting it locally.

## Models

**A model says Unavailable.** Its provider is signed out, dropped the model or blocked it on your plan. Sign in again from setup's Models step, pick another model, or click **Try it again** on a refused model ([unavailable models](/docs/connect/models/#unavailable-models)).

**Send says "Pick another model to send".** Chats never switch models automatically; choose an available model from the picker.

**A cron says "Didn't run: no default model is set."** Set a **Default model** in Settings, Models. If both the cron's model and the default are unavailable, the error reports "Didn't run:" with both reasons.

**"Models unavailable." in Settings, Models.** Visor couldn't read Pi's model list. Click **Retry**, then check `~/.pi/agent/models.json` for syntax errors if you edited it.

**A sign-in fails with "Sign-in failed."** Click **Try again**. For ChatGPT image sign-in on another machine, paste the final browser callback URL into the field Visor shows.

## GitHub

| Message                                                                                                             | What to do                                                                                                 |
| ------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| GitHub couldn't find that pull request or repository. A private one the signed-in account can't see looks the same. | Verify the PR number and repo name. For private repos, check `gh auth status` uses an account with access. |
| gh isn't signed in to GitHub, or its token was refused. Check `gh auth status`.                                     | Run `gh auth status`, then `gh auth login --web` if logged out.                                            |
| GitHub is rate limiting this account. Try again in a few minutes.                                                   | Wait a few minutes; other tools sharing this account count toward the same limit.                          |
| Couldn't reach GitHub. Check the network connection.                                                                | Verify the backend machine can reach `github.com`.                                                         |
| GitHub read failed: _reason_, or GitHub said no: _reason_                                                           | GitHub returned the error directly, usually due to permissions or PR state.                                |

If GitHub is missing from the rail, Visor can't find `gh`. Install it and click **Check again** in setup's Tools step, or restart the backend ([GitHub](/docs/connect/github/)).

## Jira

| Message                                                                                     | What to do                                                                                                                      |
| ------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| Set JIRA_API_TOKEN to use the Jira view.                                                    | Export `JIRA_API_TOKEN` in your shell profile, then choose **Restart Backend** from the Visor menu.                             |
| Jira read failed. Check JIRA_API_TOKEN and the jira CLI login.                              | Run `jira me` and confirm the token matches the CLI's account.                                                                  |
| The Jira CLI couldn't read your assigned tickets. Run `jira me` to check it can reach Jira. | Run `jira me` (and `jira init` if it fails), then verify the default board's Building statuses still exist.                     |
| Visor can't find the Jira CLI, jira. Install it and run `jira init`.                        | Follow [Connect Jira](/docs/connect/jira/#install-and-sign-in-to-the-cli), then choose **Restart Backend** from the Visor menu. |
| Jira didn't answer in time.                                                                 | The Jira CLI timed out after 30 seconds. Retry and check Jira availability.                                                     |
| Jira didn't accept that status change. Check the issue's workflow.                          | Your Jira workflow blocks that transition from the issue's current status.                                                      |

**Jira isn't in the rail after you set up the CLI and the token.** Restart the backend from the Visor menu so it reads the updated shell ([tokens and your shell](#tokens-and-your-shell)). See [Jira](/docs/connect/jira/).

## Projects and worktrees

| Message                                                                                               | What to do                                                          |
| ----------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------- |
| _Directory_ isn't a Git repository.                                                                   | Pick the directory containing `.git`.                               |
| Link a project to _key_ in Settings under Jira before its tickets can start.                          | Assign a **Project** beside that key in Settings, Jira.             |
| _Item_ already has _branch_ checked out in its worktree. Pick another branch, or remove _item_ first. | Choose a different branch or remove the item holding that worktree. |

## Connectors

| Message                                                                                      | What to do                                                                            |
| -------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------- |
| Home Assistant rejected the access token.                                                    | Create a new long-lived access token in your Home Assistant profile.                  |
| Home Assistant did not answer.                                                               | Confirm the URL is reachable from the backend machine.                                |
| Install the Google Workspace CLI (gws) on this machine first.                                | Run `brew install googleworkspace-cli` on the backend machine.                        |
| Google turned down the saved login                                                           | Re-run `gws auth login` and paste the new export.                                     |
| Visor can't post in that Discord channel.                                                    | Grant the bot permission to send messages and create threads in that channel.         |
| Visor can't hear yet: set up speech under Bot, Voice.                                        | Install ffmpeg and whisper.cpp and add `whisper.bin` ([voice](/docs/connect/voice/)). |
| Visor can't use the microphone. Allow it in System Settings, Privacy & Security, Microphone. | Enable Visor in Microphone settings and retry.                                        |
| Visor can't use the microphone. Allow it for this site in your browser's settings.           | Allow the microphone in the browser's site settings and retry.                        |
| Visor can't use the microphone here. Browsers offer it only on https or localhost.           | Open Visor over https or on localhost.                                                |

## Chrome extension

| Message                                       | What to do                                                                          |
| --------------------------------------------- | ----------------------------------------------------------------------------------- |
| The connection code is invalid or expired.    | Generate a new code in Settings, Browser extension (single-use, 5-minute expiry).   |
| Chrome didn't allow access to 127.0.0.1.      | Click **Allow access to 127.0.0.1** again and approve Chrome's prompt.              |
| Visor did not confirm the desktop connection. | Confirm the desktop app is open and its backend is running, then click **Connect**. |

If a capture doesn't arrive, open the target instance in the desktop app (a background backend alone can't receive captures). See [the extension's troubleshooting](/docs/using/browser-extension/#troubleshooting).

## Still stuck

Run the [demo](/docs/install/from-source/#try-it-with-demo-data) to isolate setup issues from Visor bugs. If it's a bug, open a [GitHub issue](https://github.com/ChadLefort/visor/issues) with your version (from **About Visor** or `visor --version`), your OS, which app you use (Mac, Linux, terminal or a checkout), steps to reproduce, what you expected and the relevant lines from `backend.log`. Issues are public, so take host names, paths and ticket keys out of those lines first.
