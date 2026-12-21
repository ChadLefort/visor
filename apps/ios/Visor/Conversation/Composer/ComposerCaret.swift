import SwiftUI

#if canImport(UIKit)
  import UIKit
#else
  import AppKit
#endif

extension EnvironmentValues {
  /// An object rather than a closure, which SwiftUI can't compare, so a new one would redraw every reader.
  @Entry var composerCaret: MascotEye? = nil
}

@MainActor
enum ComposerCaret {
  private final class Engine {
    let storage = NSTextStorage()
    let layout = NSLayoutManager()
    let container = NSTextContainer(size: .zero)

    init() {
      container.lineFragmentPadding = 0
      layout.addTextContainer(container)
      storage.addLayoutManager(layout)
    }
  }

  private static let engine = Engine()

  static func across(_ text: String, caret: String.Index, font: PlatformFont, width: CGFloat) -> Double {
    guard caret <= text.endIndex, width > 0 else { return 0 }

    let string = text as NSString
    let before = text.utf16.distance(from: text.utf16.startIndex, to: caret)

    guard before > 0, string.character(at: before - 1) != 10 else { return 0 }

    let paragraphRange = string.paragraphRange(for: NSRange(location: before - 1, length: 0))
    let localBefore = before - paragraphRange.location
    let paragraph = string.substring(with: paragraphRange)

    engine.container.size = CGSize(width: width, height: .greatestFiniteMagnitude)
    engine.storage.beginEditing()
    engine.storage.replaceCharacters(in: NSRange(location: 0, length: engine.storage.length), with: paragraph)
    engine.storage.setAttributes([.font: font], range: NSRange(location: 0, length: engine.storage.length))
    engine.storage.endEditing()

    let last = engine.layout.glyphIndexForCharacter(at: localBefore - 1)
    let glyph = engine.layout.boundingRect(forGlyphRange: NSRange(location: last, length: 1), in: engine.container)

    return min(1, max(0, Double(glyph.maxX / width)))
  }
}
