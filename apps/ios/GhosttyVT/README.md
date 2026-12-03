# GhosttyVT

`libghostty-vt` for the iPhone app and `TerminalCore`, the terminal layer built on top of it.

`ghostty-vt.xcframework` is built locally and not checked in. Run `bun run ios:ghostty` from the repository root before opening `Visor.xcodeproj` or running `bun run test:swift`. Building requires Xcode and the Zig version pinned in `tooling/ios/ios-ghostty.ts`. See [the terminal doc](../../../docs/internal/ios-terminal.md).
