import SwiftUI
import VisorKit

#if canImport(UIKit)
  import UIKit
#else
  import AppKit
#endif

/// A mention drawn in the place of its syntax, which stays the text: its mark, its name and what comes after it, as on
/// the web. `MarkdownLayoutManager` draws it, and `MarkdownGlyphDelegate` gives it its width in the line.
nonisolated final class MentionChip: NSObject, @unchecked Sendable {
  private enum Tail {
    case level(NSAttributedString)
    case status(PlatformImage)

    var width: CGFloat {
      switch self {
      case .level(let level): level.size().width
      case .status(let image): image.size.width
      }
    }
  }

  private struct Key: Hashable {
    let mention: Mention
    let size: CGFloat
    let theme: VisorTheme
  }

  private static let pad: (leading: CGFloat, trailing: CGFloat) = (4, 6)
  private static let gap: CGFloat = 4
  private static let radius: CGFloat = 4
  private static let height = 1.45
  @MainActor private static var made: [Key: MentionChip] = [:]

  let width: CGFloat
  private let font: PlatformFont
  private let fill: ProseColor
  private let mark: PlatformImage
  private let name: NSAttributedString
  private let nameLeft: CGFloat
  private let tail: Tail?

  @MainActor
  static func of(_ mention: Mention, size: CGFloat) -> MentionChip {
    let key = Key(mention: mention, size: size, theme: ThemeStore.shared.theme)

    if let chip = made[key] { return chip }

    if made.count >= 500 { made.removeAll(keepingCapacity: true) }

    let chip = MentionChip(mention, size: size)

    made[key] = chip

    return chip
  }

  @MainActor
  private init(_ mention: Mention, size: CGFloat) {
    let color = mention.tone.map(ProseLook.color) ?? ProseLook.color("text")

    font = .systemFont(ofSize: size)
    fill = ProseColor(Palette.active)
    mark = Self.image(MentionMark(mention: mention))
    name = NSAttributedString(
      string: mention.name, attributes: [.font: Self.nameFont(mention, size: size), .foregroundColor: color])
    nameLeft = Self.pad.leading + mark.size.width + Self.gap + (mention.tone == nil ? 0 : size * 0.4)
    tail = mention.after.map { after in
      switch after {
      case .level(let level):
        .level(
          NSAttributedString(
            string: level.rawValue,
            attributes: [.font: PlatformFont.systemFont(ofSize: size), .foregroundColor: ProseLook.color("muted")]))
      case .status(let status): .status(Self.image(MentionStatusMark(status: status)))
      }
    }
    width = (nameLeft + name.size().width + (tail.map { Self.gap + $0.width } ?? 0) + Self.pad.trailing).rounded(.up)
  }

  @MainActor
  private static func nameFont(_ mention: Mention, size: CGFloat) -> PlatformFont {
    guard case .file = mention, let mono = PlatformFont(name: Fonts.monoFace, size: size * 0.92) else {
      return .systemFont(ofSize: size, weight: .medium)
    }

    return mono
  }

  @MainActor
  private static func image(_ view: some View) -> PlatformImage {
    let renderer = ImageRenderer(content: view)

    #if canImport(UIKit)
      renderer.scale = 3

      return renderer.uiImage ?? PlatformImage()
    #else
      renderer.scale = NSScreen.screens.map(\.backingScaleFactor).max() ?? 2

      return renderer.nsImage ?? PlatformImage()
    #endif
  }

  func box(left: CGFloat, baseline: CGFloat, room: CGFloat) -> CGRect {
    let height = (font.pointSize * Self.height).rounded()
    let middle = baseline - (font.ascender + font.descender) / 2

    return CGRect(x: left, y: (middle - height / 2).rounded(), width: min(width, room), height: height)
  }

  func drawFill(in box: CGRect, _ context: CGContext) {
    context.setFillColor(fill.cgColor)
    context.addPath(CGPath(roundedRect: box, cornerWidth: Self.radius, cornerHeight: Self.radius, transform: nil))
    context.fillPath()
  }

  func drawContent(in box: CGRect, baseline: CGFloat) {
    draw(mark, left: box.minX + Self.pad.leading, in: box)

    let tailLeft = box.maxX - Self.pad.trailing - (tail?.width ?? 0)
    let nameRight = tail == nil ? tailLeft : tailLeft - Self.gap

    draw(name, from: box.minX + nameLeft, to: nameRight, baseline: baseline)

    switch tail {
    case .level(let level): draw(level, from: tailLeft, to: box.maxX, baseline: baseline)
    case .status(let image): draw(image, left: tailLeft, in: box)
    case nil: break
    }
  }

  private func draw(_ image: PlatformImage, left: CGFloat, in box: CGRect) {
    let place = CGRect(
      x: left, y: box.midY - image.size.height / 2, width: image.size.width, height: image.size.height)

    #if canImport(UIKit)
      image.draw(in: place)
    #else
      image.draw(in: place, from: .zero, operation: .sourceOver, fraction: 1, respectFlipped: true, hints: nil)
    #endif
  }

  private func draw(_ words: NSAttributedString, from left: CGFloat, to right: CGFloat, baseline: CGFloat) {
    guard right > left, let font = words.attribute(.font, at: 0, effectiveRange: nil) as? PlatformFont else { return }

    let height = font.ascender - font.descender

    words.draw(
      with: CGRect(x: left, y: baseline - font.ascender, width: (right - left).rounded(.up), height: height),
      options: [.usesLineFragmentOrigin, .truncatesLastVisibleLine], context: nil)
  }
}

extension NSAttributedString {
  var hasChips: Bool {
    var found = false

    enumerateAttribute(.markdownMention, in: NSRange(location: 0, length: length)) { value, _, stop in
      if value != nil {
        found = true
        stop.pointee = true
      }
    }

    return found
  }
}

extension NSMutableAttributedString {
  /// Draws a mention as its chip, whose place in the line its first character takes.
  func drawChip(for found: FoundMention) {
    let first = NSRange(location: found.range.location, length: 1)
    let rest = NSRange(location: found.range.location + 1, length: found.range.length - 1)
    let font = attribute(.font, at: first.location, effectiveRange: nil) as? PlatformFont
    let chip = MentionChip.of(found.mention, size: font?.pointSize ?? ProseLook.em(.body))

    for hidden in [NSAttributedString.Key.markdownHidden, .markdownSymbol] { removeAttribute(hidden, range: first) }

    addAttribute(.markdownMention, value: chip, range: first)
    addAttribute(.markdownHidden, value: true, range: rest)
  }
}
