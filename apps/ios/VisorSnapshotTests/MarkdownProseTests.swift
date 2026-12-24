import SwiftUI
import Testing
import UIKit
import VisorKit

@testable import Visor

// oxlint-disable-next-line visor/comments
// Joins the serialized snapshot suite because it changes the app's theme.
extension Snapshots {
  private static func edited(_ text: String) -> VisorTheme {
    VisorTheme(
      id: "custom", name: "Custom", scheme: "dark", palette: VisorTheme.oneDark.palette.merging(["text": text]) { $1 })
  }

  private static func ink(_ prose: NSAttributedString) throws -> [CGFloat] {
    let color = try #require(prose.attribute(.foregroundColor, at: 0, effectiveRange: nil) as? UIColor)
    var red: CGFloat = 0
    var green: CGFloat = 0
    var blue: CGFloat = 0
    var alpha: CGFloat = 0

    color.getRed(&red, green: &green, blue: &blue, alpha: &alpha)

    return [red, green, blue, alpha]
  }

  private static func prose(_ text: String) throws -> NSAttributedString {
    let pieces = MarkdownRead.of(text).pieces(commits: [:], size: .large)

    return try #require(pieces.compactMap { if case .prose(let prose) = $0.kind { prose } else { nil } }.first)
  }

  @Test func editingACustomThemeRedrawsItsProse() throws {
    let before = ThemeStore.shared.choice
    defer { ThemeStore.shared.apply(before) }

    let text = "A paragraph drawn in a theme edited under the same id."

    ThemeStore.shared.apply(.picked(Self.edited("#ffffff")))

    let light = try Self.ink(Self.prose(text))

    ThemeStore.shared.apply(.picked(Self.edited("#101010")))

    let dark = try Self.ink(Self.prose(text))

    #expect(light[0] > 0.9 && dark[0] < 0.1, "Prose kept the old text color: \(light) then \(dark)")
  }

  @Test func editingACustomThemeRedrawsTheStillMascot() throws {
    let before = ThemeStore.shared.choice
    defer { ThemeStore.shared.apply(before) }

    let base = VisorTheme.oneDark

    func drawn(_ accent: String) throws -> Data {
      ThemeStore.shared.apply(
        .picked(
          VisorTheme(
            id: "custom", name: "Custom", scheme: base.scheme,
            palette: base.palette.merging(["accent": accent]) { $1 })))

      return try #require(ImageRenderer(content: StillMascot(size: 40)).uiImage?.pngData())
    }

    #expect(try drawn("#ff0000") != drawn("#00ff00"), "The mascot kept the old accent glow")
  }

  @Test func mergedProseReadsBlockByBlock() throws {
    let text = "Here is a plan:\n\n### Next\n\n1. Fix the board\n- [ ] Restock the cake\n\n> Keep it short."
    let coordinator = SelectableLine.Coordinator()
    let view = coordinator.makeView()

    coordinator.show(SelectableSpec(text: try Self.prose(text)), in: view)
    view.frame = CGRect(x: 0, y: 0, width: 320, height: 600)
    view.layoutIfNeeded()

    let blocks = try #require(view.accessibilityElements as? [UIAccessibilityElement])

    #expect(!view.isAccessibilityElement)
    #expect(
      blocks.map(\.accessibilityLabel) == [
        "Here is a plan:", "Next", "1. Fix the board", "Unchecked, Restock the cake", "Keep it short.",
      ])
    #expect(blocks.map { $0.accessibilityTraits.contains(.header) } == [false, true, false, false, false])

    let frames = blocks.map(\.accessibilityFrameInContainerSpace)

    #expect(frames.allSatisfy { $0.height > 0 })

    for (above, below) in zip(frames, frames.dropFirst()) {
      #expect(above.maxY <= below.minY + 1, "Block frames overlap: \(above) over \(below)")
    }
  }
}
