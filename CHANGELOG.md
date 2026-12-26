# Changelog

Each version's section becomes its GitHub release notes, so write it for the people installing it.

## 0.1.2

This is a small release of fixes, most of them for setting Visor up and starting it.

- **Your password works the first time in Chrome and Edge.** The right password could put you back on the sign-in form, and you had to type it again.
- **The Mac app's notifications stay connected.** The app kept dropping its connection for them and opening it again.
- **Codex chats get their titles.** Ones you started in a terminal could show up without one.
- **Terminals come back whole in the Mac app.** After you looked at a chat, a terminal could redraw only some of its rows.
- **The login item is called Visor.** If the terminal version starts at login on your Mac, macOS listed it as "bun". It's renamed when Visor restarts after the upgrade, and the next login asks once if you want to open Visor. Click **Open**.
- **Setup sees more GitHub sign-ins.** With an older `gh`, like the one in Ubuntu 24.04, it said you weren't signed in when you were.
- **Setup knows when you can't chat yet.** If your only sign-in was for making pictures, the Mac app and the terminal treated it as a model you can chat with.
- **Visor starts when your clock jumps.** In WSL on a PC with the wrong time, it could give up on starting or refuse the sign-in it had just made.

### Install or upgrade

| For                             | New install                                      | Upgrade                                                |
| ------------------------------- | ------------------------------------------------ | ------------------------------------------------------ |
| Mac, Apple silicon and macOS 27 | `brew install --cask chadlefort/visor/visor`     | `brew upgrade --cask visor`                            |
| The terminal, on a Mac or Linux | `brew install --cask chadlefort/visor/visor-cli` | `brew upgrade --cask visor-cli && visor durable start` |

Without Homebrew, use the files below: `Visor-0.1.2.dmg` for the Mac app, the `.deb`, `.rpm` or Arch package for Linux on x86-64, a `Visor-Terminal` file for the terminal, and `Visor-Frame-0.1.2.apk` for a photo frame. The [install docs](https://visor.chadlefort.com/docs/install/macos/) have the steps for each. Apple has notarized the Mac files, and every file has a `.sha256` beside it.

## 0.1.1

This release fixes what got in the way when setting up 0.1.0 from scratch, on a clean Mac and on Linux. If you already use Visor in the terminal, the upgrade fix below is the one to get.

- **Visor starts with bash.** On a Mac whose login shell is bash, 0.1.0 couldn't start at all.
- **Every provider is there.** The downloads left out xAI, OpenRouter, Fireworks, Vercel AI Gateway and OpenCode Go. Setup and Settings now list them all.
- **Claude Code has a Sign in button.** It shows the commands to install it and sign in, and checks again when you're done.
- **Upgrades reach the running Visor.** After a Homebrew upgrade, the terminal version kept running the old one, and could stop starting at login.
- **The terminal looks right in Apple's Terminal.** Setup offers JetBrains Mono with the icons Visor uses. In terminals that show images, like Ghostty and Kitty, setup's eye is now a picture too.
- **The Mac app starts out solid.** To let the desktop show through, use Window opacity and Glass, which setup now has under the themes. If you never changed them in 0.1.0, the upgrade makes your window solid too.
- **Visor comes back to the front** after you allow a permission in the Mac app's setup.
- **The Mac app's menu bar panel is whole again.** It opened with its contents cut off, so you couldn't see what needs you or what's running.
- **Swiping back and forward in the Mac app stutters less,** most of all on the calendar.
- **On Linux,** setup shows install commands for your package manager, and the folder picker opens in your home folder.

Visor now runs on Pi 1.12.

### Install or upgrade

| For                             | New install                                      | Upgrade                                                |
| ------------------------------- | ------------------------------------------------ | ------------------------------------------------------ |
| Mac, Apple silicon and macOS 27 | `brew install --cask chadlefort/visor/visor`     | `brew upgrade --cask visor`                            |
| The terminal, on a Mac or Linux | `brew install --cask chadlefort/visor/visor-cli` | `brew upgrade --cask visor-cli && visor durable start` |

Without Homebrew, use the files below: `Visor-0.1.1.dmg` for the Mac app, the `.deb`, `.rpm` or Arch package for Linux on x86-64, a `Visor-Terminal` file for the terminal, and `Visor-Frame-0.1.1.apk` for a photo frame. The [install docs](https://visor.chadlefort.com/docs/install/macos/) have the steps for each. Apple has notarized the Mac files, and every file has a `.sha256` beside it.

## 0.1.0

This is the first public release of Visor, the app I use every day to work with coding agents side by side.

You give it a ticket or a task, and one conversation takes it from research to a green pull request. You approve each stage, or turn on Auto and it runs until it needs you. It uses the model accounts you already have, such as Claude, ChatGPT or GitHub Copilot.

A few things to try first:

- **Panes.** In the Mac app, chats, files, terminals and the browser split one window however you like.
- **Needs you.** Every question, approval and blocker lands in one list at the top of the sidebar. Answer it there and it clears.
- **Orchestrate.** A chat can split big work into runs on the models and machines you pick, and you steer them all from that chat.
- **VMs.** With [devvm](https://devvm.dev) installed, a chat gets its own Linux VM and its own copy of the project.
- **The terminal.** `visor` opens the same chats in a terminal, also on a server without a screen.

There's also a code editor, GitHub and Jira pages, crons, and a dashboard for an old Android photo frame. The [docs](https://visor.chadlefort.com/docs/) cover the rest.

In a workflow, Visor stops agents from merging a pull request, pushing the default branch or deploying. Merging is yours to do. Antigravity models run their own shell, and [these limits don't cover it](https://visor.chadlefort.com/docs/connect/models/#antigravity).

### Install

| For                                | Get                                                                                                                                                             |
| ---------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Mac, Apple silicon and macOS 27    | `brew install --cask chadlefort/visor/visor`, or `Visor-0.1.0.dmg` ([steps](https://visor.chadlefort.com/docs/install/macos/))                                  |
| Linux on x86-64                    | The `.deb`, `.rpm` or Arch package ([steps](https://visor.chadlefort.com/docs/install/linux/))                                                                  |
| The terminal, on a Mac or Linux    | `brew install --cask chadlefort/visor/visor-cli`, or the `Visor-Terminal` file for your computer ([steps](https://visor.chadlefort.com/docs/install/terminal/)) |
| VMs                                | Nothing. Visor downloads the Linux `Visor-Terminal` file itself the first time a chat starts in a VM                                                            |
| An Android photo frame on the wall | `Visor-Frame-0.1.0.apk` ([steps](https://visor.chadlefort.com/docs/frame/overview/#install-the-app))                                                            |

Apple has notarized the Mac files, and every file has a `.sha256` beside it. You need `git`. Visor asks for the rest when you first open it.

This is an early version and there are probably bugs. If you find one, please [open an issue](https://github.com/ChadLefort/visor/issues). I want to fix it.
