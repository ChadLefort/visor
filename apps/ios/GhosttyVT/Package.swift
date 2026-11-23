// swift-tools-version: 6.2
import PackageDescription

// libghostty-vt, which `bun run ios:ghostty` builds into ghostty-vt.xcframework here, and the
// terminal the app draws on it. The framework is git-ignored, so build it before opening the project.
let warningsAsErrors: [SwiftSetting] = [.treatAllWarnings(as: .error)]

let package = Package(
  name: "GhosttyVT",
  platforms: [.iOS("27.0"), .macOS("27.0")],
  products: [.library(name: "TerminalCore", targets: ["TerminalCore"])],
  targets: [
    .binaryTarget(name: "GhosttyVt", path: "ghostty-vt.xcframework"),
    .target(
      name: "TerminalCore", dependencies: ["GhosttyVt"], swiftSettings: warningsAsErrors,
      linkerSettings: [.linkedLibrary("c++")]),
    .testTarget(
      name: "TerminalCoreTests", dependencies: ["TerminalCore", "GhosttyVt"], swiftSettings: warningsAsErrors),
  ]
)
