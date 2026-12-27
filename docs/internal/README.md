# Contributor docs

Internal docs for working on Visor's codebase. None of these are published.

Published user docs live in [`apps/site/src/content/docs/docs/`](../../apps/site/src/content/docs/docs/) at [visor.chadlefort.com/docs](https://visor.chadlefort.com/docs/).

| Doc                                         | Covers                                                                         |
| ------------------------------------------- | ------------------------------------------------------------------------------ |
| [Product contract](north-star.md)           | Workflow, safety rules and out-of-scope items                                  |
| [Monorepo](monorepo.md)                     | Workspace boundaries and server conventions                                    |
| [Testing](testing.md)                       | Test suites, browser tests, migrations and performance                         |
| [Performance bench](bench.md)               | Bench commands, history and metrics                                            |
| [Managed protocol](managed-protocol.md)     | `visor managed` contract for preparing worktrees                               |
| [CLI internals](cli.md)                     | `visor` CLI capabilities, custom visors and machine interfaces                 |
| [VMs](vms.md)                               | How chats run in devvm VMs, and what a VM is trusted with                      |
| [Antigravity](antigravity.md)               | Antigravity agent turns, tool limits and Google's terms                        |
| [Visor's MCP server](mcp.md)                | MCP endpoint, protocol versions, access rules and tools                        |
| [Editor](editor.md)                         | `@visor/editor` layout, host integration and rules                             |
| [UI](ui.md)                                 | `@visor/ui` layout, forms, client state and keyboard navigation                |
| [Windows](windows.md)                       | The Windows app, Visor in WSL, and trying and building both                    |
| [Shared](shared.md)                         | `@visor/shared` layout and adding an agent tool                                |
| [Brand](brand.md)                           | `@visor/brand` assets, mark edits, build and checks                            |
| [Browser extension](browser-extension.md)   | Building, testing and validating the Chrome extension                          |
| [Third-party notices](notices.md)           | Bundled licenses and notice generation                                         |
| [Pane popups](pane-popups.md)               | How the browser pane handles popups and frames                                 |
| [Screen tool](screen-tool.md)               | How agents read and use browser pages                                          |
| [Browser pane relay](browser-pane-relay.md) | Linked instance chats using this Mac's browser pane                            |
| [Sharing](sharing.md)                       | LAN sharing, certificates, Nearby and code linking                             |
| [Backups and trials](profile.md)            | Backing up profiles before builds and testing fresh runs                       |
| [iOS app](ios-app.md)                       | Native iPhone and Mac apps: architecture, backend, Mac release, voice and Siri |
| [Improvements](improvements.md)             | Planned improvements                                                           |

See [`DESIGN.md`](../../DESIGN.md) for UI rules and [`CHANGELOG.md`](../../CHANGELOG.md) for release notes.
