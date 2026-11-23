import SwiftUI
import UIKit

extension EnvironmentValues {
  /// Hears where a composer's caret sits across its line as the owner types or moves it, from 0 at
  /// the line's start to 1 at its end.
  @Entry var composerCaret: ((Double) -> Void)?
}

/// Where the owner's caret last sat across the new chat composer's line, for Home's Sentinel to
/// follow. Each move is its own, so the same spot twice still counts as typing.
struct CaretSpot: Equatable {
  let across: Double
  let moved = UUID()
}

enum ComposerCaret {
  /// How far across its line the caret sits in `text`, wrapped in `font` as a field `width` wide wraps it.
  static func across(_ text: String, caret: String.Index, font: UIFont, width: CGFloat) -> Double {
    guard caret <= text.endIndex, width > 0 else { return 0 }

    let string = text as NSString
    let before = text.utf16.distance(from: text.utf16.startIndex, to: caret)

    guard before > 0, string.character(at: before - 1) != 10 else { return 0 }

    let storage = NSTextStorage(string: text, attributes: [.font: font])
    let layout = NSLayoutManager()
    let container = NSTextContainer(size: CGSize(width: width, height: .greatestFiniteMagnitude))

    container.lineFragmentPadding = 0
    layout.addTextContainer(container)
    storage.addLayoutManager(layout)

    let last = layout.glyphIndexForCharacter(at: before - 1)
    let glyph = layout.boundingRect(forGlyphRange: NSRange(location: last, length: 1), in: container)

    return min(1, max(0, Double(glyph.maxX / width)))
  }
}
