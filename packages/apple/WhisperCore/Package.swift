// swift-tools-version: 6.2
import PackageDescription

let warningsAsErrors: [SwiftSetting] = [.treatAllWarnings(as: .error)]

let package = Package(
  name: "WhisperCore",
  platforms: [.iOS("27.0"), .macOS("27.0")],
  products: [.library(name: "WhisperCore", targets: ["WhisperCore"])],
  targets: [
    .binaryTarget(
      name: "whisper",
      url: "https://github.com/ggml-org/whisper.cpp/releases/download/v1.9.2/whisper-v1.9.2-xcframework.zip",
      checksum: "af74fed13ea7f2d5ca2a39d9f58ec177713fafd7cab63aef4e27b79f3ceca80b"),
    .target(name: "WhisperCore", dependencies: ["whisper"], swiftSettings: warningsAsErrors),
    .testTarget(name: "WhisperCoreTests", dependencies: ["WhisperCore"], swiftSettings: warningsAsErrors),
  ]
)
