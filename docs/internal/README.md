# Contributor docs

Internal docs for working on Visor's codebase. None of these are published.

Published user docs live in [`apps/site/src/content/docs/docs/`](../../apps/site/src/content/docs/docs/) at [visor.chadlefort.com/docs](https://visor.chadlefort.com/docs/).

| Doc                                         | Covers                                                          |
| ------------------------------------------- | --------------------------------------------------------------- |
| [Product contract](north-star.md)           | Workflow, safety rules and out-of-scope items                   |
| [Monorepo](monorepo.md)                     | Workspace boundaries and server conventions                     |
| [Testing](testing.md)                       | Test suites, browser tests, migrations and performance          |
| [Performance bench](bench.md)               | Bench commands, history and metrics                             |
| [Managed protocol](managed-protocol.md)     | `visor managed` contract for preparing worktrees                |
| [Dev containers](dev-containers.md)         | Preparing, running and removing container workspaces            |
| [CLI internals](cli.md)                     | `visor` CLI capabilities, custom visors and machine interfaces  |
| [Antigravity](antigravity.md)               | Antigravity agent turns, server, Visor tools and questions      |
| [Visor's MCP server](mcp.md)                | MCP endpoint, protocol versions, access rules and tools         |
| [Editor](editor.md)                         | `@visor/editor` layout, host integration and rules              |
| [UI](ui.md)                                 | `@visor/ui` layout, forms, client state and keyboard navigation |
| [Shared](shared.md)                         | `@visor/shared` layout and adding an agent tool                 |
| [Brand](brand.md)                           | `@visor/brand` assets, mark edits, build and checks             |
| [Browser extension](browser-extension.md)   | Building, testing and validating the Chrome extension           |
| [Third-party notices](notices.md)           | Bundled licenses and notice generation                          |
| [Pane popups](pane-popups.md)               | How the browser pane handles popups and frames                  |
| [Browser pane relay](browser-pane-relay.md) | Linked instance chats using this Mac's browser pane             |
| [Sharing](sharing.md)                       | LAN sharing, certificates, Nearby and code linking              |
| [Backups and trials](profile.md)            | Backing up profiles before builds and testing fresh runs        |
| [iOS app](ios-app.md)                       | Native iPhone app architecture, backend, voice and Siri         |
| [iPhone terminal](ios-terminal.md)          | iPhone terminal, libghostty-vt, Visor shells and Rex            |
| [Improvements](improvements.md)             | Planned improvements                                            |
| [Agent VMs](experiments/boxery.md)          | Boxery VM research for isolated agent work                      |

See [`DESIGN.md`](../../DESIGN.md) for UI rules and [`CHANGELOG.md`](../../CHANGELOG.md) for release notes.
