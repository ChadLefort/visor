import UIKit

struct ProseLink {
  let title: String
  let url: URL
}

final class ProseTextView: UITextView {
  var actions: (_ words: String, _ links: [ProseLink]) -> [UIAccessibilityCustomAction] = { _, _ in [] }
  private var blocks: [ProseBlock]?

  func show(_ text: NSAttributedString) {
    attributedText = text
    blocks = nil
  }

  override var isAccessibilityElement: Bool {
    get { false }
    set {}
  }

  override var accessibilityElements: [Any]? {
    get {
      if let blocks { return blocks }

      let read = readBlocks()

      blocks = read

      return read
    }
    set {}
  }

  static func words(_ text: NSAttributedString) -> String {
    var words = ""

    text.enumerateAttribute(.markdownMarker, in: NSRange(location: 0, length: text.length)) { marker, range, _ in
      if marker == nil { words += (text.string as NSString).substring(with: range) }
    }

    return words
  }

  fileprivate func frame(of range: NSRange) -> CGRect {
    let glyphs = layoutManager.glyphRange(forCharacterRange: range, actualCharacterRange: nil)

    return layoutManager.boundingRect(forGlyphRange: glyphs, in: textContainer)
      .offsetBy(dx: textContainerInset.left, dy: textContainerInset.top)
  }

  private func readBlocks() -> [ProseBlock] {
    guard let text = attributedText else { return [] }

    var blocks: [ProseBlock] = []

    text.enumerateAttribute(.markdownBlock, in: NSRange(location: 0, length: text.length)) { value, range, _ in
      guard let span = value as? MarkdownSpan else { return }

      let piece = text.attributedSubstring(from: range)
      let words = Self.words(piece).trimmingCharacters(in: .whitespacesAndNewlines)
      var links: [ProseLink] = []

      piece.enumerateAttribute(.link, in: NSRange(location: 0, length: piece.length)) { link, linked, _ in
        guard let url = link as? URL else { return }

        links.append(ProseLink(title: (piece.string as NSString).substring(with: linked), url: url))
      }

      let block = ProseBlock(accessibilityContainer: self)

      block.range = range
      block.words = words
      block.links = links
      block.accessibilityLabel = span.lead.map { "\($0) \(words)" } ?? words
      block.accessibilityTraits = span.heading ? [.staticText, .header] : .staticText
      blocks.append(block)
    }

    return blocks
  }
}

private final class ProseBlock: UIAccessibilityElement {
  var range = NSRange()
  var words = ""
  var links: [ProseLink] = []

  private var prose: ProseTextView? { accessibilityContainer as? ProseTextView }

  override var accessibilityFrameInContainerSpace: CGRect {
    get { prose?.frame(of: range) ?? .zero }
    set {}
  }

  override var accessibilityCustomActions: [UIAccessibilityCustomAction]? {
    get { prose?.actions(words, links) }
    set {}
  }
}
