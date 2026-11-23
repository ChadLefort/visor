// swift-tools-version: 6.2
import PackageDescription

let warningsAsErrors: [SwiftSetting] = [.treatAllWarnings(as: .error)]

let package = Package(
  name: "VisorKit",
  platforms: [.iOS("27.0"), .macOS("27.0")],
  products: [.library(name: "VisorKit", targets: ["VisorKit"])],
  targets: [
    .target(name: "VisorKit", resources: [.process("Resources")], swiftSettings: warningsAsErrors),
    .testTarget(
      name: "VisorKitTests",
      dependencies: ["VisorKit"],
      resources: [.copy("Fixtures")],
      swiftSettings: warningsAsErrors
    ),
  ]
)
