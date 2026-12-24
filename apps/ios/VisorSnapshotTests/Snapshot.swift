import SnapshotTesting
import SwiftUI
import Testing
import UIKit
import VisorKit

@testable import Visor

@Suite(.serialized, .timeLimit(.minutes(1)))
struct Snapshots {}

/// Checks `view` against its reference image beside this file, drawn in One Dark and dark mode at
/// the screen's scale with Reduce Motion on, so nothing moves. `bun run ios:snapshots` runs these on
/// the one simulator it pins and says so in `VISOR_SNAPSHOTS`; anywhere else they fail rather than
/// draw images that don't compare.
@MainActor
func assertLook(
  _ view: some View, named name: String, screen: Bool = true,
  fileID: StaticString = #fileID, filePath: StaticString = #filePath, testName: String = #function,
  line: UInt = #line, column: UInt = #column
) throws {
  try #require(
    ProcessInfo.processInfo.environment["VISOR_SNAPSHOTS"] == "1",
    "Run bun run ios:snapshots, which pins the simulator these images are drawn on.")

  let scene = try #require(UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }.first)
  let traits = UITraitCollection {
    $0.userInterfaceStyle = .dark
    $0.displayScale = scene.screen.scale
    // oxlint-disable-next-line visor/comments -- the simulator inherits the Mac display's gamut
    // Left unset, the gamut follows the Mac's display: Display P3 draws 16-bit extended-range images whose
    // saturated pixels no longer compare with the sRGB reference images.
    $0.displayGamut = .SRGB
  }
  let layout: SwiftUISnapshotLayout =
    screen
    ? .device(
      config: ViewImageConfig(
        safeArea: scene.windows.first?.safeAreaInsets ?? .zero, size: scene.screen.bounds.size, traits: traits))
    : .sizeThatFits

  ThemeStore.shared.apply(.picked(.oneDark))

  assertSnapshot(
    of: view.frame(width: screen ? nil : scene.screen.bounds.width).background(Palette.bg)
      // SwiftUI's own setter, which reads as the system's Reduce Motion everywhere under it.
      .environment(\._accessibilityReduceMotion, true),
    // Glass and materials draw only in a real window. Glass also antialiases a few pixels differently
    // from run to run, a little past swift-snapshot-testing's usual 0.98, so a pixel may differ by a
    // CIE delta E of 5, and one in ten thousand by more.
    as: .image(
      drawHierarchyInKeyWindow: true, precision: 0.9999, perceptualPrecision: 0.95, layout: layout, traits: traits),
    named: name, fileID: fileID, file: filePath, testName: testName, line: line, column: column)
}
