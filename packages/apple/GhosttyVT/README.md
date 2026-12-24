# GhosttyVT

`libghostty-vt` for the iPhone and Mac apps and `TerminalCore`, the terminal layer built on top of it.

`ghostty-vt.xcframework` is built locally and not checked in. `bun run test:swift` links it for you; run `bun run ios:ghostty` from the repository root before opening `Visor.xcodeproj` or `VisorMac.xcodeproj` in a new worktree. Building requires Xcode and the Zig version pinned in `tooling/ios/ios-ghostty.ts`.
