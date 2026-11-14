# Security

Visor runs on your own machine, for one owner, and gives coding agents real access to it: your files, shells, Git, GitHub and whatever you connect. Read [agent tools and sandboxing](https://visor.chadlefort.com/docs/using/agent-tools/) and [signing in and local trust](https://visor.chadlefort.com/docs/install/signing-in/) for what Visor limits and what it doesn't.

## Reporting a vulnerability

Report it privately, not in a public issue. Open this repository's **Security** tab on GitHub and choose **Report a vulnerability**. That starts a private advisory only the maintainer can read.

Include what you can:

- the Visor version and your operating system;
- where the attacker starts: the network, another user on the machine, a web page, content an agent reads, a sandboxed chat;
- the steps to reproduce it;
- what the attacker ends up able to read or do.

Visor is a hobby project with one maintainer. There is no bounty and no promised response time, but every report is read, and a fix credits you unless you ask it not to.

## Supported versions

Only the latest release gets fixes.

## What counts

These are the boundaries Visor means to hold, so a way around one is a vulnerability:

- **Sign-in.** Visor listens only on 127.0.0.1 until you share it, and anything beyond loopback needs the owner's password. Reaching Visor's server, or acting as the owner there, without signing in counts, whether from the network or from another user on the same machine.
- **Other origins.** A web page, an artifact an agent published or a browser extension message acting as the owner against Visor, or a linked instance doing more than its link grants it.
- **The sandbox.** A sandboxed chat or cron reading something the sandbox says it hides, changing something it says is read-only, or running a command outside it.
- **The workflow guard.** A command staged work runs that merges a pull request, deploys, pushes the default branch, or changes files in a read-only stage.
- **Secrets.** Credentials or file contents in logs, in what the browser downloads, or sent anywhere the owner didn't connect.

## What doesn't

- An agent in an ordinary chat doing what its tools allow. Ordinary chats run without a sandbox, by design. Only a sandboxed cron's chats, and the chats those start, run in one.
- Someone you allowed to message the bot, on Discord or by voice, doing what an ordinary chat can. Their chats have the owner's reach.
- The sandbox's documented limits. It hides a list of secret stores, not the rest of the machine or the network, and the docs say where each platform falls short.
- The workflow guard's documented limits. It reads the commands staged work runs, not what a script they run goes on to do, so it stops an agent's mistakes rather than one talked into working around it. Protect your default branch on GitHub as well.
- The browser Visor drives. The DevTools port of the desktop app's browser pane, or of a Chrome you configured, listens on this machine without a sign-in, as Chrome's always does, so other programs on the machine can reach that browser.
- Sign-in attempts being counted per connecting address, so everyone behind one reverse proxy shares a count.
- An agent following instructions hidden in content it reads, while staying inside what it was already allowed to do. Report it when it gets the agent past one of the boundaries above.
- Anything that needs the attacker to already be the owner, or to already run as the owner's user account.
- The Mac app's signature. Downloads are signed ad hoc, not with an Apple Developer ID, and aren't notarized, so the signature says nothing about who built them; the `.sha256` beside each download is what ties a copy to its release. A build from source signed with its [local signing identity](https://visor.chadlefort.com/docs/install/from-source/#keep-macos-permissions-across-builds) is trusted by nothing but that Mac's permissions.
