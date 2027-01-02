---
title: Install on Windows (WSL)
description: Visor on Windows runs in WSL, and its app can set WSL up for you. Install it, check the unsigned download, choose a distro, reach Visor from your phone, update and uninstall.
---

Visor on Windows needs WSL, Microsoft's way to run Linux inside Windows. If you don't have it, Visor's app installs it for you.

The window is a Windows app. Visor itself, your agents, terminals and projects are in a Linux distro in WSL, much like Visual Studio Code's WSL support. You install one app on Windows, and it puts the matching Visor for Linux into the distro. Without WSL, the app can only open [a Visor on another computer](#use-a-visor-on-another-computer).

## What you need

- A PC with an x64 processor and Windows 11, or Windows 10 version 2004 or newer. We haven't tried it on Windows 10. It needs Microsoft's [WebView2 Runtime](https://developer.microsoft.com/microsoft-edge/webview2/), which comes with Windows 11.
- WSL 2 with a distro that uses glibc, such as Ubuntu, Debian or Fedora, with `git`, `tar` and `gzip`. If WSL or a distro is missing, Visor offers to install it, with Ubuntu as the distro. Installing WSL needs an administrator's permission and one restart.
- WSL 2.5.1 or newer for the current Ubuntu. Visor offers to update an older one, or run `wsl --update` yourself.

## Install

1. Download `Visor-<version>-windows-x64.zip` and its `.sha256` file from the [latest release](https://github.com/ChadLefort/visor/releases/latest).
2. [Check the download](#check-the-download).
3. Right-click the zip and choose **Extract All**. Setup reads a hidden folder beside it, so it doesn't work from inside the zip or moved out on its own.
4. Open `Visor-Setup.exe` in the extracted folder. It installs Visor for your Windows user, adds it to the Start menu and the desktop, and opens it.

### Install with WinGet

```powershell
winget install ChadLefort.Visor
```

WinGet comes with Windows 11. It checks the download against the release and installs Visor for your Windows user, without opening it. Then open Visor from the Start menu. Microsoft approves each version first, so a new one can take a few days to reach WinGet.

### Check the download

In PowerShell, in the folder with both files:

```powershell
$zip = "Visor-<version>-windows-x64.zip"
(Get-FileHash $zip).Hash -eq (Get-Content "$zip.sha256").Split(" ")[0]
```

It prints `True` when the download matches. If it prints `False`, delete the zip and download it again.

### "Windows protected your PC"

The Windows files aren't signed, because Visor has no Windows code signing certificate. Windows SmartScreen warns about apps it can't tie to a known publisher, so it can show **Windows protected your PC** when you open Setup. Once you've checked the download, choose **More info**, then **Run anyway**. Some managed PCs don't offer **Run anyway**, and there you have to ask whoever manages it.

On a PC with **Smart App Control** turned on, Windows can block Visor with no **Run anyway** to press. It has no exception for a single app, so the only way to use Visor there is to turn Smart App Control off in Windows Security, under **App & browser control**. That turns it off for every app.

### Install without clicking

`Visor-<version>-windows-x64-silent.exe`, from the same release, installs or updates Visor without a window or a question. Use it in a script. It downloads the app from that release and checks its SHA-256, puts Visor where Setup would, and doesn't open it.

```powershell
.\Visor-<version>-windows-x64-silent.exe --json
```

It prints one line of JSON and ends with 0 when Visor is installed. Without `--json` the line is for people. It isn't signed either, and it can't replace Visor while it's open, so choose **Stop Visor and its agents** first. The files whose names start with `stable-win-x64` in the release are what it downloads. You don't need them yourself.

## The first time you open it

Visor looks at your WSL and shows only the screens you need. With one distro, it goes straight to setting up there.

| Screen                              | What it does                                                                                                                                                                                                     |
| ----------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Visor needs WSL                     | Runs Microsoft's `wsl --install`. Windows asks for an administrator's permission.                                                                                                                                |
| Restart to finish                   | Windows has to restart before a distro can start. Visor opens again when you sign back in, and then installs Ubuntu.                                                                                             |
| Install Ubuntu                      | WSL is on but has no distro. If your WSL is too old for the current Ubuntu, Visor updates it first, and asks before it does if that would stop a program like Docker Desktop.                                    |
| Pick a Linux user name and password | A new Ubuntu has no user yet. Linux asks for this password when you install something, and it doesn't have to match your Windows one. The distro's own terminals open as this user too, the next time it starts. |
| Where should Visor run?             | Pick one of your distros. One that is still on WSL 1 has an **Upgrade** button, because Visor needs WSL 2.                                                                                                       |
| Turn on virtualization              | WSL needs a setting in the menu your PC shows before Windows starts. **Open guide** opens Microsoft's page about it.                                                                                             |
| Setting up Visor                    | Downloads Visor for Linux from the same release, checks its SHA-256 against the one the app came with, unpacks it in the distro and starts it.                                                                   |

Microsoft's own "Welcome to WSL" window can open behind Visor after it installs Ubuntu. You can close it.

Then the usual [setup page](/docs/install/first-launch/) opens. The app signs in by itself. Browsers, also on the same PC, need the password from step 1 of setup ([signing in](/docs/install/signing-in/)).

Agents and tools are the distro's own. Install `gh`, Claude Code and the rest in the distro, and keep projects in its own folders, such as `~/projects`, because Linux reads files under `/mnt/c` more slowly. Visor doesn't count programs installed on Windows as installed in the distro.

### Use a Visor on another computer

**Use another Visor** on those screens connects the window to a Visor that [shares itself on your network](/docs/settings/instances/#share-on-this-network). You don't need WSL for that, and nothing else gets installed on the PC. You sign in with that Visor's password.

## Close, switch and stop

[The window](/docs/settings/desktop/#the-window-on-linux-and-windows) works as it does on Linux.

Closing the window hides it. Visor's icon stays in the Windows tray, and your agents keep working. Its menu says which distro Visor is running in and how many agents are working, and has:

- **Open Visor**, which brings the window back. So does opening Visor from the Start menu.
- **Switch distro**, which stops Visor in this distro and starts it in another. Each distro has its own chats and settings, and only one can run Visor at a time, because they share one network.
- **Stop Visor and its agents**, which stops Visor in the distro and quits the app. It asks first unless no agents are working. **Quit Visor** in the window's ☰ menu does the same.

If the window shows [a Visor on another computer](#use-a-visor-on-another-computer), closing it quits the app, and that Visor carries on. The tray menu then has **Quit Visor** instead of **Stop Visor and its agents**.

Signing out of Windows or shutting it down stops the distro too. Agents that were working carry on when Visor starts again.

## Update and uninstall

When a newer version is out, Settings, Advanced says so ([new versions](/docs/settings/settings/#new-versions)). Press **Update** there, also if you installed Visor with WinGet. Visor downloads the new version while it keeps running, then its window closes, and it opens again as the new version after a minute or two.

To update by hand, choose **Stop Visor and its agents** from the tray, then download, check and extract the new version and run its Setup. Setup refuses while Visor is still open. The next time you open Visor, it updates its copy in the distro. Your chats, settings and projects stay as they are.

To uninstall, choose **Stop Visor and its agents** from the tray, then remove Visor in Windows Settings, Apps, Installed apps. **App** keeps the Windows app's own data, and **App and Data** removes that too. Neither touches the distro. To remove Visor from there:

```sh
rm -rf ~/.local/share/visor-windows
```

If you clicked **Use in Terminal and add its skill**, also delete the `~/.local/bin/visor` link and, if you don't want it, `~/.agents/skills/visor-cli`.

Your chats, settings and connections are in `~/.config/visor` in the distro. Delete that folder only if you want them gone ([where your data lives](/docs/install/data/)).

## Where things are

| What                                          | Where                                         |
| --------------------------------------------- | --------------------------------------------- |
| Chats, settings, connections, the backend log | `~/.config/visor` in the distro               |
| Visor for Linux                               | `~/.local/share/visor-windows` in the distro  |
| The Windows app                               | `%LOCALAPPDATA%\dev.visor.desktop\stable\app` |
| Which distro you chose and your editor        | `%LOCALAPPDATA%\dev.visor.desktop\stable`     |

`wsl --unregister <distro>` deletes a distro with everything in it, including Visor's data. [Back it up](/docs/install/data/#backups) and copy the backup out of the distro first.

## Reach it from your phone

WSL isn't on your home network by default, so sharing Visor doesn't let a phone in yet. On Windows 11 version 22H2 or newer, Visor can connect it for you. Finish what your agents are doing first, because WSL restarts on the way.

1. Set a password and turn on **Share on this network** ([Reach Visor from your phone](/docs/install/signing-in/#reach-visor-from-your-phone), steps 1 and 2).
2. Choose **Connect to your network**, right below that switch. The button is only there while WSL isn't connected.
3. Read what is going to happen and choose **Connect and restart WSL**. Windows asks if **Windows PowerShell** may make changes. That's Visor opening its two ports in the firewall, so choose **Yes**.
4. Wait for Visor to open again. The first time, that takes up to two minutes.
5. Click **Add a phone** and go on as usual.

The restart stops every distro and what runs in them, your agents and Docker Desktop included. Conversations carry on where they left off.

This only works on networks that Windows calls private. If yours is public, open Settings, Network & internet in Windows, choose your network and set it to **Private network**.

### What it changes

- `%UserProfile%\.wslconfig` gets `networkingMode=mirrored` under `[wsl2]`. All your distros are then on the same network as the PC, which Microsoft calls [mirrored mode](https://learn.microsoft.com/windows/wsl/networking#mirrored-mode-networking).
- Windows gets a firewall rule named `Visor`. It lets devices on private networks reach ports 3140 and 3141 in WSL.
- The distro gets Avahi, which announces Visor's `.local` name. Visor can install it with `apt-get` or `dnf`. In another distro, install a package with `avahi-publish` yourself first.

If your WSL was already in mirrored mode and the distro had Avahi, the button isn't there and the firewall rule is missing. Add it yourself in PowerShell opened as administrator:

```powershell
New-NetFirewallHyperVRule -Name "Visor" -DisplayName "Visor" -Direction Inbound -VMCreatorId "{40E0AC32-46A5-438A-A0B2-2B479E8F2E90}" -Protocol TCP -LocalPorts 3140,3141 -Profiles Private
```

To undo it all, take that line out of `.wslconfig` and run this in PowerShell opened as administrator:

```powershell
Remove-NetFirewallHyperVRule -Name "Visor"
wsl --shutdown
```

## What isn't there yet

- The [browser pane](/docs/settings/desktop/#conversation-browser) of the Mac and Linux apps.
- A folder picker. Type the project's path in the distro instead.
- Editors other than Visual Studio Code, which opens projects through its WSL extension.
- Opening a chat by clicking its Windows notification.
- Starting Visor when you sign in to Windows.
- An app for PCs with an ARM processor.

[VMs](/docs/using/vms/) haven't been tried inside WSL.
