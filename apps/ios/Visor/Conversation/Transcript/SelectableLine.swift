import SwiftUI
import UIKit

nonisolated struct ReplyComment: Equatable {
  let conversation: String
  let take: @MainActor @Sendable (String) -> Void

  static func == (left: Self, right: Self) -> Bool { left.conversation == right.conversation }
}

extension EnvironmentValues {
  @Entry var replyComment: ReplyComment? = nil
}

struct SelectableSpec: Equatable {
  let text: NSAttributedString

  static func == (left: Self, right: Self) -> Bool { left.text === right.text }
}

// oxlint-disable-next-line visor/comments
/// SwiftUI's selectable Text takes no edit menu items, so a reply's prose is a UITextView to offer Comment.
struct SelectableLine: UIViewRepresentable {
  let spec: SelectableSpec
  let comment: ReplyComment
  @Environment(\.openURL) private var openURL
  @Environment(\.replyListen) private var listen

  func makeCoordinator() -> Coordinator { Coordinator() }

  func makeUIView(context: Context) -> ProseTextView {
    let view = context.coordinator.makeView()
    let accent = UIColor(Palette.accent)

    view.linkTextAttributes = [.foregroundColor: accent]
    context.coordinator.linkColor = accent

    return view
  }

  func updateUIView(_ view: ProseTextView, context: Context) {
    let coordinator = context.coordinator

    coordinator.comment = comment
    coordinator.listen = listen
    coordinator.openURL = openURL

    let accent = UIColor(Palette.accent)

    if coordinator.linkColor?.isEqual(accent) != true {
      view.linkTextAttributes = [.foregroundColor: accent]
      coordinator.linkColor = accent
    }

    coordinator.show(spec, in: view)
  }

  // oxlint-disable-next-line visor/comments
  // SwiftUI can ask for a size before it updates the view with a new spec, so the spec is shown first.
  // A stack also asks at zero and unbounded widths on every layout pass; zero would set the text one
  // letter a line, so it takes the unbounded answer's height.
  func sizeThatFits(_ proposal: ProposedViewSize, uiView: ProseTextView, context: Context) -> CGSize? {
    let coordinator = context.coordinator

    coordinator.show(spec, in: uiView)

    guard let width = proposal.width, width.isFinite else { return coordinator.fit(.greatestFiniteMagnitude, uiView) }

    guard width > 0 else { return CGSize(width: 0, height: coordinator.fit(.greatestFiniteMagnitude, uiView).height) }

    return CGSize(width: width, height: coordinator.fit(width, uiView).height)
  }

  final class Coordinator: NSObject, UITextViewDelegate {
    var comment: ReplyComment?
    var listen: ReplyListen?
    var openURL: OpenURLAction?
    var linkColor: UIColor?
    private var shown: NSAttributedString?
    private var fits: [CGFloat: CGSize] = [:]
    private let storage = NSTextStorage()

    // oxlint-disable-next-line visor/comments
    // TextKit 1 lays the whole text out when asked its size, where TextKit 2 estimates the height of
    // what it hasn't laid out yet, and its layout manager is what draws a quote's bar.
    func makeView() -> ProseTextView {
      let layout = MarkdownLayoutManager()
      let container = NSTextContainer(size: CGSize(width: 0, height: CGFloat.greatestFiniteMagnitude))

      container.widthTracksTextView = true
      container.lineFragmentPadding = 0
      layout.addTextContainer(container)
      storage.addLayoutManager(layout)

      let view = ProseTextView(frame: .zero, textContainer: container)

      view.isEditable = false
      view.isScrollEnabled = false
      view.backgroundColor = .clear
      view.textContainerInset = .zero
      view.setContentCompressionResistancePriority(.defaultLow, for: .horizontal)
      view.delegate = self
      view.actions = { [weak self] words, links in self?.actions(words, links) ?? [] }

      return view
    }

    func show(_ spec: SelectableSpec, in view: ProseTextView) {
      guard shown !== spec.text else { return }

      view.show(spec.text)
      shown = spec.text
      fits = [:]
    }

    func fit(_ width: CGFloat, _ view: UITextView) -> CGSize {
      if let known = fits[width] { return known }

      let fitted = view.sizeThatFits(CGSize(width: width, height: .greatestFiniteMagnitude))
      let size = CGSize(width: fitted.width.rounded(.up), height: fitted.height.rounded(.up))

      fits[width] = size

      return size
    }

    func textView(
      _ textView: UITextView, editMenuForTextIn range: NSRange, suggestedActions: [UIMenuElement]
    ) -> UIMenu? {
      guard range.length > 0, let comment else { return nil }

      let selected = ProseTextView.words(textView.attributedText.attributedSubstring(from: range))
      let action = UIAction(title: "Comment", image: UIImage(systemName: "text.bubble")) { _ in comment.take(selected) }
      var children = suggestedActions + [action]

      if let listen {
        children.append(
          UIAction(title: "Listen", image: UIImage(systemName: "speaker.wave.2")) { _ in listen.play(selected) })
      }

      return UIMenu(children: children)
    }

    func textView(_ textView: UITextView, primaryActionFor textItem: UITextItem, defaultAction: UIAction) -> UIAction? {
      guard case .link(let url) = textItem.content, let openURL else { return defaultAction }

      return UIAction { _ in openURL(url) }
    }

    // oxlint-disable-next-line visor/comments
    // VoiceOver reaches neither the edit menu nor a link inside a block, so each block offers them.
    private func actions(_ words: String, _ links: [ProseLink]) -> [UIAccessibilityCustomAction] {
      var actions = links.map { link in
        UIAccessibilityCustomAction(name: "Open \(link.title)") { [weak self] _ in
          self?.openURL?(link.url)

          return true
        }
      }

      if let comment {
        actions.append(
          UIAccessibilityCustomAction(name: "Comment") { _ in
            comment.take(words)

            return true
          })
      }

      if let listen {
        actions.append(
          UIAccessibilityCustomAction(name: "Listen") { _ in
            listen.play(words)

            return true
          })
      }

      return actions
    }
  }
}

private nonisolated final class MarkdownLayoutManager: NSLayoutManager {
  override func drawBackground(forGlyphRange glyphsToShow: NSRange, at origin: CGPoint) {
    super.drawBackground(forGlyphRange: glyphsToShow, at: origin)

    guard let storage = textStorage, let context = UIGraphicsGetCurrentContext() else { return }

    let characters = characterRange(forGlyphRange: glyphsToShow, actualGlyphRange: nil)

    storage.enumerateAttribute(.markdownQuote, in: characters) { value, shown, _ in
      guard let color = value as? UIColor else { return }

      var range = NSRange()

      _ = storage.attribute(
        .markdownQuote, at: shown.location, longestEffectiveRange: &range,
        in: NSRange(location: 0, length: storage.length))

      let glyphs = glyphRange(forCharacterRange: range, actualCharacterRange: nil)
      let spacing =
        (storage.attribute(.paragraphStyle, at: range.location, effectiveRange: nil) as? NSParagraphStyle)?
        .lineSpacing ?? 0
      var bar = CGRect.null

      enumerateLineFragments(forGlyphRange: glyphs) { _, used, _, _, _ in bar = bar.union(used) }

      guard !bar.isNull else { return }

      let trailing = NSMaxRange(glyphs) < numberOfGlyphs ? spacing : 0

      context.setFillColor(color.cgColor)
      context.fill(CGRect(x: origin.x, y: origin.y + bar.minY, width: 3, height: max(0, bar.height - trailing)))
    }
  }
}
