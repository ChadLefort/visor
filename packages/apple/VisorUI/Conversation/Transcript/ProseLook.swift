import SwiftUI

#if canImport(UIKit)
  import UIKit

  typealias ProseColor = UIColor
#else
  import AppKit

  typealias ProseColor = NSColor
#endif

// oxlint-disable-next-line visor/comments -- macOS text styles run smaller than iOS's
/// A Mac's text styles run smaller than the design.
enum ProseLook {
  #if canImport(UIKit)
    static let body = Font.body
    static let table = Font.subheadline
    static let tool = Font.subheadline.weight(.medium)
    static let toolLines = false
    static let toolHeight: CGFloat = 0
    static let toolPad: (batch: CGFloat, call: CGFloat) = (12, 11)
    static let namesVisor = false
    static var assistantName: Font { ChatFont.caption.weight(.semibold) }
    static var assistantNameColor: Color { Palette.muted }
    static let toolRadius: CGFloat = 14
    static var toolEdge: Color { Palette.borderSubtle }
    static var cardEdge: Color { .clear }
    static let inlineCode: CGFloat = 15
    static let avatarGap: CGFloat = 12
    static let avatar: CGFloat = 26
    static var text: Color { Palette.text }
    nonisolated static let lineSpacing: CGFloat = 5
    nonisolated static let blockGap: CGFloat = 14
    nonisolated static let itemGap: CGFloat = 6
    nonisolated static let headingGap: (above: CGFloat, below: CGFloat) = (22, 8)
    nonisolated static let splitsLists = false
    static let nameGap: CGFloat = 12
    static let codeSpacing: CGFloat = 0
    static var codeFill: Color { Palette.panelLight }
    nonisolated static let codeRadius: CGFloat = 0
    nonisolated static let codeChipHeight: CGFloat = 0
    nonisolated static let codePad: CGFloat = 0
    // oxlint-disable-next-line visor/comments -- a non-scrolling UITextView lays out its whole height at once
    // A text view that doesn't scroll lays out and draws its whole height at once, so a very long
    // reply splits into a few views rather than one several screens tall.
    static let longestRun = 1500

    static func heading(_ level: Int) -> Font {
      level == 1 ? .title3.weight(.semibold) : level == 2 ? .headline : .body.weight(.semibold)
    }

    static func em(_ style: PlatformFont.TextStyle) -> CGFloat { UIFont.preferredFont(forTextStyle: style).pointSize }

    static func color(_ key: String) -> ProseColor { Palette.ui(key) }
  #else
    static let body = Font.system(size: em(.body))
    static let table = Font.system(size: em(.subheadline))
    static let tool = Font.system(size: 14)
    static let toolLines = true
    static let toolHeight: CGFloat = 34
    static let toolPad: (batch: CGFloat, call: CGFloat) = (6, 8)
    static let namesVisor = true
    static let assistantName = Font.system(size: 14, weight: .semibold)
    static var assistantNameColor: Color { Palette.text }
    static let toolRadius: CGFloat = 12
    static var toolEdge: Color { Palette.text.opacity(0.06) }
    static var cardEdge: Color { toolEdge }
    static let inlineCode: CGFloat = 13.5
    static let avatarGap: CGFloat = 16
    static let avatar: CGFloat = 30
    static var text: Color { Palette.muted.mix(with: Palette.text, by: 0.4, in: .device) }
    nonisolated static let lineSpacing: CGFloat = 7
    nonisolated static let blockGap: CGFloat = 20
    nonisolated static let itemGap: CGFloat = 8
    nonisolated static let headingGap: (above: CGFloat, below: CGFloat) = (28, 12)
    nonisolated static let splitsLists = true
    static let nameGap: CGFloat = 9
    static let codeSpacing: CGFloat = 4
    static var codeFill: Color { Palette.text.opacity(0.06) }
    nonisolated static let codeRadius: CGFloat = 6
    nonisolated static let codeChipHeight: CGFloat = 21
    nonisolated static let codePad: CGFloat = 4
    // oxlint-disable-next-line visor/comments -- AppKit tiles a long text view up to the texture size
    // AppKit draws a long text view in tiles, so a reply stays one selectable run until it nears a texture's height.
    static let longestRun = 30_000

    static func heading(_ level: Int) -> Font {
      .system(size: em(MarkdownProse.headingStyle(level)), weight: .semibold)
    }

    static func color(_ key: String) -> ProseColor { NSColor(Palette.named(key)) }

    static func em(_ style: PlatformFont.TextStyle) -> CGFloat {
      switch style {
      case .title3: 17
      case .subheadline: 13
      default: 15
      }
    }
  #endif

  nonisolated static func styled(_ font: PlatformFont, bold: Bool, italic: Bool) -> PlatformFont {
    guard bold || italic else { return font }

    #if canImport(UIKit)
      var traits: UIFontDescriptor.SymbolicTraits = []

      if bold { traits.insert(.traitBold) }

      if italic { traits.insert(.traitItalic) }

      return font.fontDescriptor.withSymbolicTraits(traits).map { UIFont(descriptor: $0, size: font.pointSize) } ?? font
    #else
      var traits: NSFontDescriptor.SymbolicTraits = []

      if bold { traits.insert(.bold) }

      if italic { traits.insert(.italic) }

      return NSFont(descriptor: font.fontDescriptor.withSymbolicTraits(traits), size: font.pointSize) ?? font
    #endif
  }
}
