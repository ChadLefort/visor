import AppKit
import SwiftUI

// oxlint-disable-next-line visor/comments -- SwiftUI selectable Text accepts no context menu items
/// SwiftUI's selectable Text takes no menu items, so a reply's prose is an NSTextView to offer Comment.
struct SelectableLine: NSViewRepresentable {
  let spec: SelectableSpec
  let comment: ReplyComment
  @Environment(\.openURL) private var openURL
  @Environment(\.replyListen) private var listen

  func makeCoordinator() -> Coordinator { Coordinator() }

  func makeNSView(context: Context) -> NSTextView { context.coordinator.makeView() }

  func updateNSView(_ view: NSTextView, context: Context) {
    let coordinator = context.coordinator

    coordinator.comment = comment
    coordinator.listen = listen
    coordinator.openURL = openURL
    view.linkTextAttributes = [.foregroundColor: NSColor(Palette.accent), .cursor: NSCursor.pointingHand]
    coordinator.show(spec)
  }

  // oxlint-disable-next-line visor/comments -- SwiftUI calls sizeThatFits before updateNSView
  // SwiftUI can ask for a size before it updates the view with a new spec, so the spec is shown first.
  func sizeThatFits(_ proposal: ProposedViewSize, nsView: NSTextView, context: Context) -> CGSize? {
    let coordinator = context.coordinator

    coordinator.show(spec)

    guard let width = proposal.width, width.isFinite else { return coordinator.fit(.greatestFiniteMagnitude) }

    return CGSize(width: width, height: coordinator.fit(max(width, 1)).height)
  }

  final class Coordinator: NSObject, NSTextViewDelegate {
    var comment: ReplyComment?
    var listen: ReplyListen?
    var openURL: OpenURLAction?
    private var shown: NSAttributedString?
    private var fits: [CGFloat: CGSize] = [:]
    private var picked = ""
    private let storage = NSTextStorage()
    private let layout = MarkdownLayoutManager()
    private let container = NSTextContainer(size: CGSize(width: 0, height: CGFloat.greatestFiniteMagnitude))

    // oxlint-disable-next-line visor/comments -- TextKit 1 layout and drawing behaviour
    // TextKit 1 lays the whole text out when asked its size, and its layout manager is what draws a quote's bar.
    func makeView() -> NSTextView {
      container.widthTracksTextView = true
      container.lineFragmentPadding = 0
      layout.addTextContainer(container)
      storage.addLayoutManager(layout)

      let view = NSTextView(frame: .zero, textContainer: container)

      view.isEditable = false
      view.isSelectable = true
      view.isVerticallyResizable = false
      view.isHorizontallyResizable = false
      view.drawsBackground = false
      view.textContainerInset = .zero
      view.setContentCompressionResistancePriority(.defaultLow, for: .horizontal)
      view.delegate = self

      return view
    }

    func show(_ spec: SelectableSpec) {
      guard shown !== spec.text else { return }

      storage.setAttributedString(spec.text)
      shown = spec.text
      fits = [:]
    }

    func fit(_ width: CGFloat) -> CGSize {
      if let known = fits[width] { return known }

      let laid = container.size

      container.size = CGSize(width: width, height: .greatestFiniteMagnitude)
      layout.ensureLayout(for: container)

      let used = layout.usedRect(for: container)
      let size = CGSize(width: used.width.rounded(.up), height: used.height.rounded(.up))

      container.size = laid
      fits[width] = size

      return size
    }

    func textView(_ view: NSTextView, menu: NSMenu, for event: NSEvent, at charIndex: Int) -> NSMenu? {
      let range = view.selectedRange()

      guard range.length > 0, comment != nil || listen != nil else { return menu }

      picked = MarkdownProse.words(storage.attributedSubstring(from: range))

      var added = [NSMenuItem]()

      if comment != nil { added.append(item("Comment", symbol: "text.bubble", action: #selector(commentOnPick))) }

      if listen != nil { added.append(item("Listen", symbol: "speaker.wave.2", action: #selector(listenToPick))) }

      for (index, item) in (added + [.separator()]).enumerated() { menu.insertItem(item, at: index) }

      return menu
    }

    func textView(_ view: NSTextView, clickedOnLink link: Any, at charIndex: Int) -> Bool {
      guard let url = link as? URL ?? (link as? String).flatMap(URL.init(string:)), let openURL else { return false }

      openURL(url)

      return true
    }

    private func item(_ title: String, symbol: String, action: Selector) -> NSMenuItem {
      let item = NSMenuItem(title: title, action: action, keyEquivalent: "")

      item.target = self
      item.image = NSImage(systemSymbolName: symbol, accessibilityDescription: nil)

      return item
    }

    @objc private func commentOnPick() { comment?.take(picked) }

    @objc private func listenToPick() { listen?.play(picked) }
  }
}
