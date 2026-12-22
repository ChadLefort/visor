import Foundation
import VisorKit

/// A typing reply's received block, cut to what has typed of it. Its text lays out whole, once per
/// arrival, and `drawn` counts the UTF-16 units of its last text that draw: of the text Markdown shows,
/// so syntax counts for nothing. Nil draws it whole.
struct TypedBlock: Hashable {
  let block: MarkdownBlock
  let drawn: Int?
  let cursor: Bool
}

struct TypedMarkdown {
  let blocks: [TypedBlock]
  let lit: Bool

  func reveal(_ index: Int) -> TextReveal? {
    let typed = blocks[index]

    guard typed.drawn != nil || typed.cursor else { return nil }

    return TextReveal(drawn: typed.drawn ?? .max, cursor: typed.cursor ? lit : nil)
  }
}

enum TypedBlocks {
  /// `typed` is the typed part of the text `received` was read from, with `TypingUnits.cursorMark` where
  /// the cursor goes. A block that reads as something else once more arrives shows as typed, and a table
  /// shows its typed rows whole.
  static func read(_ received: [MarkdownBlock], typed: String) -> [TypedBlock] {
    var unmarked: [MarkdownBlock]?

    return MarkdownBlocks.read(typed).enumerated().map { index, part in
      if index < received.count, let cut = cut(received[index], to: part) { return cut }

      let blocks = unmarked ?? MarkdownBlocks.read(typed.replacingOccurrences(of: TypingUnits.cursorMark, with: ""))

      unmarked = blocks

      return TypedBlock(block: index < blocks.count ? blocks[index] : part, drawn: nil, cursor: false)
    }
  }

  private static func cut(_ block: MarkdownBlock, to part: MarkdownBlock) -> TypedBlock? {
    switch (block, part) {
    case (.paragraph(let text), .paragraph(let typed)), (.quote(let text), .quote(let typed)):
      return cut(block, text, typed, length: MarkdownText.drawnLength)
    case (.heading(let level, let text), .heading(let typedLevel, let typed)) where level == typedLevel:
      return cut(block, text, typed, length: MarkdownText.drawnLength)
    case (.list(let items), .list(let typedItems)):
      guard let typed = typedItems.last, typedItems.count <= items.count else { return nil }

      let shown = Array(items.prefix(typedItems.count))

      return cut(.list(shown), shown[shown.count - 1].text, typed.text, length: MarkdownText.drawnLength)
    case (.code(let code, _), .code(let typed, _)):
      return cut(block, code, typed) { $0.utf16.count }
    case (.table(let rows, let columns), .table(let typedRows, _)):
      guard typedRows.count <= rows.count else { return nil }

      return TypedBlock(block: .table(Array(rows.prefix(typedRows.count)), columns), drawn: nil, cursor: false)
    default:
      return block == part ? TypedBlock(block: block, drawn: nil, cursor: false) : nil
    }
  }

  private static func cut(
    _ block: MarkdownBlock, _ text: String, _ typed: String, length: (String) -> Int
  ) -> TypedBlock {
    guard let mark = typed.range(of: TypingUnits.cursorMark) else {
      return TypedBlock(block: block, drawn: typed == text ? nil : length(typed), cursor: false)
    }

    return TypedBlock(block: block, drawn: length(String(typed[..<mark.lowerBound])), cursor: true)
  }
}
