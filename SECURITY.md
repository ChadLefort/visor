# Security

Visor runs on your machine for one owner and gives coding agents real access to your files, shells, Git, GitHub and connected services. See [agent tools and sandboxing](https://visor.chadlefort.com/docs/using/agent-tools/) and [signing in and local trust](https://visor.chadlefort.com/docs/install/signing-in/) for what Visor restricts and what it does not.

## Reporting a vulnerability

Report vulnerabilities privately, not in a public issue. Open this repository's **Security** tab on GitHub and select **Report a vulnerability** to start a private advisory.

Include:

- Your Visor version and OS.
- Where the attacker starts (network, another local user, a web page, untrusted content an agent reads, a sandboxed chat).
- Reproduction steps.
- What the attacker can read or do.

Visor is a single-maintainer hobby project with no bounty or guaranteed response time. Every report is read, and fixes credit you unless you ask otherwise.

## Supported versions

Only the latest release receives fixes. Visor asks GitHub for the latest release when it starts and once a day, and Settings, the Mac app's About window and `visor durable status` say when a newer one is out. The request carries no sign-in and nothing about you, and a switch in Settings, Advanced turns it off.

## What counts

Bypassing any of these boundaries is a vulnerability:

- **Sign-in.** Visor listens on `127.0.0.1` until you share it, and refuses to answer beyond this machine at a plain `http` address. Beyond loopback the owner signs in with the password (plus a two-factor code when enabled), a passkey, or the linked identity provider; passkeys and single sign-on don't ask for the two-factor code. Adding a passkey, an identity provider or an MCP client in Settings requires the current password, and a new password removes every MCP client. A sign-in made on this machine, device sign-in included, is never accepted on a request from another machine. Reaching Visor or acting as the owner without signing in counts, from the network or another local user.
- **The MCP endpoint.** `/api/mcp` takes only a token the owner created or one Visor minted for an Antigravity chat, on loopback as anywhere else. Calling a tool without a token, with a revoked one, above the token's tier, or in a chat other than the token's counts.
- **Other origins.** A web page, published agent artifact or browser extension acting as the owner against Visor.
- **Link scope.** Linked instances belong to one owner and act as that owner on each other: a member can sign the owner in on another member, start and continue chats and runs there, restart its backend, send notifications through the leader, use the tabs open in the Mac app's browser while it shows that member, and change shared settings, the password hash included. Something that isn't a current member doing any of this counts, as does a removed member still doing it, a member changing who is in the group or who leads without the leader's signature, or a member getting a certificate authority that could vouch for names outside `.local` and private addresses pinned, served or trusted. Every call between members is signed for one instance, one path, one body and one minute.
- **The iPhone app.** The app trusting a certificate, or sending the owner's password or session, to a Visor the owner didn't confirm; Visor's own certificate authority vouching for a host that isn't Visor's; or a notification, widget or Siri action acting without the phone being unlocked. The app acts on a notification only when the owner's server signed it for that phone, and a terminal or approval answer only applies to the prompt or stage it showed.
- **The sandbox.** A sandboxed chat reading paths outside its reach, changing files or running commands, an agent in a VM reaching files or commands on the host, or a memory its VM wasn't given, or reading an MCP token or reaching the control socket that creates them.
- **The workflow guard.** Staged work running a command that merges a PR, deploys, pushes the default branch or edits files during a read-only stage.
- **Secrets.** Credentials or file contents appearing in logs, browser downloads or requests to services you did not connect.

## What doesn't

- Ordinary chats using their allowed tools. Ordinary chats run unsandboxed by design; only memory reviews run in a sandbox, and chats and crons you put in a VM run there.
- Users you allowed to message the bot via Discord or voice exercising ordinary chat capabilities.
- Documented sandbox limits. The sandbox closes off files and commands, not the web. A sandboxed chat can still open pages, also on this machine's own ports, where Visor's sign-in is the boundary.
- Documented VM limits. A VM can write everything in a folder it shares, so code in a ticket's VM can change its worktree's `.git`, which Git on your computer reads. Opening a VM ticket's files on Visor's Code page also runs that project's lint, format and language server setup on your computer.
- Documented workflow guard limits. The guard inspects top-level commands, not what invoked scripts do internally, and it lets agents push tags and create GitHub releases, also in a project that deploys from them. Protect your default branch and such tags on GitHub as well.
- The local DevTools port of the Linux app's browser pane or of a Chrome instance you configured. Chrome exposes DevTools locally without auth, so other local processes can reach it. The Mac app's browser pane opens no port.
- A reverse proxy on the same machine making its clients look local: they share one sign-in rate limit, and device sign-in can't tell them apart.
- Anything a process holding a valid MCP token does within that token's tier. A client token is briefly visible to other local users in the process list while `visor mcp connect claude` runs.
- An Antigravity model's own shell and file tools. They run outside the workflow guard and the sandbox; the guard covers only the calls Antigravity makes to Visor's tools.
- Browsers sending cookies by host, not port: a program serving another port on the same host can receive the session cookie if you visit it in the same browser profile. Visor refuses background requests from other ports' pages, but not a cookie replayed on this machine. From another machine, a cookie from `127.0.0.1` is refused.
- DNS rebinding between Visor's check and the browser's own lookup when opening a page-named favicon or a lent pane address.
- iPhone notifications go through the publisher's relay and Apple. Alerts are encrypted for the phone, so both see only a placeholder. Live Activities can't be encrypted, so both can read their text after Visor masks what looks like a secret. Anyone holding a phone's push token and the credential the relay gave that phone can make an unsigned alert appear; the app won't act on it.
- Phone setup on port 3140 is plain HTTP; only the certificate fingerprint in the QR code and in Settings is out of a network attacker's reach. A removed instance keeps what it already synced, so change the password after removing a machine you no longer control.
- Two-factor backup codes and the authenticator secret are encrypted with a key in the same profile database. Reading that database is already owner access.
- A person holding an unlocked phone that is signed in.
- Prompt injection staying within what the agent was already allowed to do. Report it when it crosses one of the boundaries above.
- Attacks that require already running as the owner's local user account.
- Local source builds signed ad hoc or with a [local signing identity](https://visor.chadlefort.com/docs/install/from-source/#keep-macos-permissions-across-builds). Those signatures only preserve macOS permissions on your own Mac and do not establish third-party trust. Official releases are Developer ID signed and notarized, with `.sha256` checksums beside each download.
