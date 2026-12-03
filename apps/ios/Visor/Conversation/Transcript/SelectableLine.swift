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

// oxlint-disable-next-line visor/comments
/// SwiftUI's selectable Text takes no edit menu items, so a reply's line is a UITextView to offer Comment.
struct SelectableLine: UIViewRepresentable {
  let text: NSAttributedString
  let comment: ReplyComment
  @Environment(\.openURL) private var openURL
  @Environment(\.replyListen) private var listen

  func makeCoordinator() -> Coordinator { Coordinator() }

  func makeUIView(context: Context) -> UITextView {
    let view = UITextView()

    view.isEditable = false
    view.isScrollEnabled = false
    view.backgroundColor = .clear
    view.textContainerInset = .zero
    view.textContainer.lineFragmentPadding = 0
    view.setContentCompressionResistancePriority(.defaultLow, for: .horizontal)
    view.delegate = context.coordinator

    return view
  }

  func updateUIView(_ view: UITextView, context: Context) {
    context.coordinator.comment = comment
    context.coordinator.listen = listen
    context.coordinator.openURL = openURL
    view.linkTextAttributes = [.foregroundColor: UIColor(Palette.accent)]

    if !view.attributedText.isEqual(to: text) { view.attributedText = text }
  }

  func sizeThatFits(_ proposal: ProposedViewSize, uiView: UITextView, context: Context) -> CGSize? {
    let width = proposal.width ?? .greatestFiniteMagnitude
    let fitted = uiView.sizeThatFits(CGSize(width: width, height: .greatestFiniteMagnitude))

    return CGSize(width: proposal.width ?? fitted.width, height: fitted.height)
  }

  final class Coordinator: NSObject, UITextViewDelegate {
    var comment: ReplyComment?
    var listen: ReplyListen?
    var openURL: OpenURLAction?

    func textView(
      _ textView: UITextView, editMenuForTextIn range: NSRange, suggestedActions: [UIMenuElement]
    ) -> UIMenu? {
      guard range.length > 0, let comment else { return nil }

      let selected = (textView.text as NSString).substring(with: range)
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
  }
}

extension MarkdownText {
  // oxlint-disable-next-line visor/comments
  /// SwiftUI's fonts don't convert to UIKit's, so marked runs (code, commits) take the mono face here.
  static func selectable(
    _ line: String, commits: [String: String], style: UIFont.TextStyle, weight: UIFont.Weight, color: Color,
    lineSpacing: CGFloat
  ) -> NSAttributedString {
    let size = UIFont.preferredFont(forTextStyle: style).pointSize
    let base = UIFont.systemFont(ofSize: size, weight: weight)
    let paragraph = NSMutableParagraphStyle()
    let text = inline(line, commits: commits)
    let result = NSMutableAttributedString()

    paragraph.lineSpacing = lineSpacing

    for run in text.runs {
      let intent = run.inlinePresentationIntent ?? []
      let shown = run[AttributeScopes.SwiftUIAttributes.ForegroundColorAttribute.self]
      let marked = run[AttributeScopes.SwiftUIAttributes.BackgroundColorAttribute.self]
      var traits: UIFontDescriptor.SymbolicTraits = []

      if intent.contains(.stronglyEmphasized) { traits.insert(.traitBold) }

      if intent.contains(.emphasized) { traits.insert(.traitItalic) }

      var attributes: [NSAttributedString.Key: Any] = [
        .font: marked != nil
          ? UIFont(name: Fonts.monoFace, size: 15) ?? .monospacedSystemFont(ofSize: 15, weight: .regular)
          : base.fontDescriptor.withSymbolicTraits(traits).map { UIFont(descriptor: $0, size: size) } ?? base,
        .foregroundColor: UIColor(shown ?? color),
        .paragraphStyle: paragraph,
      ]

      if let marked { attributes[.backgroundColor] = UIColor(marked) }

      if intent.contains(.strikethrough) { attributes[.strikethroughStyle] = NSUnderlineStyle.single.rawValue }

      if let link = run.link { attributes[.link] = link }

      result.append(NSAttributedString(string: String(text[run.range].characters), attributes: attributes))
    }

    return result
  }
}
