# Contributor docs

These docs are for people working on Visor's code. None of them are published.

The user docs live in [`apps/site/src/content/docs/docs/`](../../apps/site/src/content/docs/docs/) and are published at [visor.chadlefort.com/docs](https://visor.chadlefort.com/docs/).

| Doc                                         | Covers                                                                    |
| ------------------------------------------- | ------------------------------------------------------------------------- |
| [Product contract](north-star.md)           | The workflow, its safety rules and what's out of scope                    |
| [Monorepo](monorepo.md)                     | Workspace boundaries and server conventions                               |
| [Testing](testing.md)                       | What and how to test, browser tests, migrations and performance           |
| [Performance bench](bench.md)               | The bench's commands, history and metrics                                 |
| [Managed protocol](managed-protocol.md)     | The `visor managed` contract Visor uses to prepare worktrees              |
| [Dev containers](dev-containers.md)         | How container workspaces are prepared, run and removed                    |
| [CLI internals](cli.md)                     | The `visor` CLI's capabilities, your own visor and machine interfaces     |
| [Antigravity](antigravity.md)               | Antigravity as a chat's agent: its turn, MCP tools, modes and questions   |
| [Visor's MCP server](mcp.md)                | The one MCP endpoint, both protocol eras, its tokens and its tool catalog |
| [Editor](editor.md)                         | `@visor/editor`'s layout, host integration and rules                      |
| [UI](ui.md)                                 | `@visor/ui`'s layout, forms, client state and keyboard navigation         |
| [Shared](shared.md)                         | `@visor/shared`'s layout and adding an agent tool                         |
| [Brand](brand.md)                           | `@visor/brand`'s files, changing the mark and its build and check         |
| [Browser extension](browser-extension.md)   | Building, testing and validating the Chrome extension                     |
| [Third-party notices](notices.md)           | The licences each download carries and how they're generated              |
| [Pane popups](pane-popups.md)               | How the browser pane stands in for popups and their frames                |
| [Browser pane relay](browser-pane-relay.md) | Built: a linked instance's chat using this Mac's browser pane             |
| [Sharing](sharing.md)                       | Sharing on the network, Visor's certificates, Nearby and code linking     |
| [Backups and trials](profile.md)            | Backing up before a build and trying Visor as a fresh user                |
| [iOS app](ios-app.md)                       | What the iPhone app does, its backend, voice and Siri                     |
| [iPhone terminal](ios-terminal.md)          | The iPhone app's terminal: libghostty-vt, Visor's shells and Rex          |
| [Improvements](improvements.md)             | Planned improvements                                                      |
| [Agent VMs](experiments/boxery.md)          | Research on Boxery for agent work that needs a VM                         |

UI rules are in [`DESIGN.md`](../../DESIGN.md), and release notes in [`CHANGELOG.md`](../../CHANGELOG.md).
