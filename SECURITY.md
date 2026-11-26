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

Only the latest release receives fixes.

## What counts

Bypassing any of these boundaries is a vulnerability:

- **Sign-in.** Visor listens on `127.0.0.1` until you share it, and access beyond loopback requires the owner's password. Reaching Visor or acting as the owner without signing in counts, from the network or another local user.
- **Other origins.** A web page, published agent artifact or browser extension acting as the owner against Visor, or a linked instance exceeding its link scope.
- **The sandbox.** A sandboxed chat or cron reading hidden paths, modifying read-only paths or running commands outside the sandbox.
- **The workflow guard.** Staged work running a command that merges a PR, deploys, pushes the default branch or edits files during a read-only stage.
- **Secrets.** Credentials or file contents appearing in logs, browser downloads or requests to services you did not connect.

## What doesn't

- Ordinary chats using their allowed tools. Ordinary chats run unsandboxed by design; only sandboxed crons, chats they spawn, and memory reviews run in a sandbox.
- Users you allowed to message the bot via Discord or voice exercising ordinary chat capabilities.
- Documented sandbox limits. The sandbox protects listed secret stores, not the whole machine or the network.
- Documented workflow guard limits. The guard inspects top-level commands, not what invoked scripts do internally. Protect your default branch on GitHub as well.
- The local DevTools port of the desktop browser pane or a configured Chrome instance. Chrome exposes DevTools locally without auth, so other local processes can reach it.
- Per-IP sign-in rate limiting shared by clients behind one reverse proxy.
- Prompt injection staying within what the agent was already allowed to do. Report it when it crosses one of the boundaries above.
- Attacks that require already running as the owner's local user account.
- Local source builds signed ad hoc or with a [local signing identity](https://visor.chadlefort.com/docs/install/from-source/#keep-macos-permissions-across-builds). Those signatures only preserve macOS permissions on your own Mac and do not establish third-party trust. Official releases are Developer ID signed and notarized, with `.sha256` checksums beside each download.
