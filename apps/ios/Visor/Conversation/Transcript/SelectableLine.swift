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
  let line: String
  let commits: [String: String]
  let style: UIFont.TextStyle
  let weight: UIFont.Weight
  let pointSize: CGFloat
  let color: Color
  let lineSpacing: CGFloat
}

// oxlint-disable-next-line visor/comments
/// SwiftUI's selectable Text takes no edit menu items, so a reply's line is a UITextView to offer Comment.
struct SelectableLine: UIViewRepresentable {
  let spec: SelectableSpec
  let comment: ReplyComment
  @Environment(\.openURL) private var openURL
  @Environment(\.replyListen) private var listen

  func makeCoordinator() -> Coordinator { Coordinator() }

  func makeUIView(context: Context) -> UITextView {
    let view = UITextView()
    let accent = UIColor(Palette.accent)

    view.isEditable = false
    view.isScrollEnabled = false
    view.backgroundColor = .clear
    view.textContainerInset = .zero
    view.textContainer.lineFragmentPadding = 0
    view.linkTextAttributes = [.foregroundColor: accent]
    view.setContentCompressionResistancePriority(.defaultLow, for: .horizontal)
    view.delegate = context.coordinator
    context.coordinator.linkColor = accent

    return view
  }

  func updateUIView(_ view: UITextView, context: Context) {
    let coordinator = context.coordinator

    coordinator.comment = comment
    coordinator.listen = listen
    coordinator.openURL = openURL

    let accent = UIColor(Palette.accent)

    if coordinator.linkColor?.isEqual(accent) != true {
      view.linkTextAttributes = [.foregroundColor: accent]
      coordinator.linkColor = accent
    }

    let textColor = UIColor(spec.color)

    if coordinator.spec != spec || coordinator.textColor?.isEqual(textColor) != true {
      view.attributedText = MarkdownText.selectable(
        spec.line, commits: spec.commits, style: spec.style, weight: spec.weight, color: spec.color,
        lineSpacing: spec.lineSpacing)
      coordinator.spec = spec
      coordinator.textColor = textColor
      coordinator.fits = [:]
    }
  }

  func sizeThatFits(_ proposal: ProposedViewSize, uiView: UITextView, context: Context) -> CGSize? {
    let width = proposal.width ?? .greatestFiniteMagnitude
    let coordinator = context.coordinator
    let fitted: CGSize

    // oxlint-disable-next-line visor/comments
    // A stack asks each line at no width and at unbounded width as well as its real one, on every layout
    // pass, so one remembered width meant typesetting the line again each time.
    if coordinator.spec == spec, let known = coordinator.fits[width] {
      fitted = known
    } else {
      fitted = uiView.sizeThatFits(CGSize(width: width, height: .greatestFiniteMagnitude))

      if coordinator.spec == spec { coordinator.fits[width] = fitted }
    }

    return CGSize(width: proposal.width ?? fitted.width, height: fitted.height)
  }

  final class Coordinator: NSObject, UITextViewDelegate {
    var comment: ReplyComment?
    var listen: ReplyListen?
    var openURL: OpenURLAction?
    var spec: SelectableSpec?
    var linkColor: UIColor?
    var textColor: UIColor?
    var fits: [CGFloat: CGSize] = [:]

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
