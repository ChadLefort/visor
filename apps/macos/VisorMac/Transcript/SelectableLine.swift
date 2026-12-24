import AppKit
import SwiftUI
import VisorKit

// oxlint-disable-next-line visor/comments -- SwiftUI selectable Text accepts no context menu items
/// SwiftUI's selectable Text takes no menu items, so a reply's prose is an NSTextView to offer Comment.
struct SelectableLine: NSViewRepresentable {
  let spec: SelectableSpec
  let comment: ReplyComment?
  let hugs: Bool
  @Environment(\.openURL) private var openURL
  @Environment(\.replyListen) private var listen

  func makeCoordinator() -> Coordinator { Coordinator() }

  func makeNSView(context: Context) -> NSTextView { context.coordinator.makeView() }

  func updateNSView(_ view: NSTextView, context: Context) {
    let coordinator = context.coordinator

    coordinator.comment = comment
    coordinator.listen = listen
    coordinator.openURL = openURL
    coordinator.applyThemeIfNeeded(to: view)
    coordinator.show(spec, in: view)
  }

  // oxlint-disable-next-line visor/comments -- SwiftUI calls sizeThatFits before updateNSView and probes width 0
  func sizeThatFits(_ proposal: ProposedViewSize, nsView: NSTextView, context: Context) -> CGSize? {
    let coordinator = context.coordinator

    coordinator.show(spec, in: nsView)

    guard let width = proposal.width, width.isFinite else {
      return coordinator.fit(.greatestFiniteMagnitude, in: nsView)
    }

    guard width > 0 else { return CGSize(width: 0, height: 18) }

    let size = coordinator.fit(width, in: nsView)

    return CGSize(width: hugs ? min(size.width, width) : width, height: size.height)
  }

  private struct FitKey: Hashable {
    let textID: ObjectIdentifier
    let widthTenths: Int
  }

  // oxlint-disable-next-line visor/comments -- ObjectIdentifier values are reused once an object is freed
  private static var globalFits: [FitKey: (text: NSAttributedString, size: CGSize)] = [:]

  final class Coordinator: NSObject, NSTextViewDelegate {
    var comment: ReplyComment?
    var listen: ReplyListen?
    var openURL: OpenURLAction?
    private var appliedTheme: VisorTheme?
    private var shown: NSAttributedString?
    private var fits: [Int: CGSize] = [:]
    private var picked = ""
    private let storage = NSTextStorage()
    private let layout = MarkdownLayoutManager()
    private let glyphs = MarkdownGlyphDelegate()
    private let container = NSTextContainer(size: CGSize(width: 0, height: CGFloat.greatestFiniteMagnitude))

    // oxlint-disable-next-line visor/comments -- TextKit 1 lays out whole text for sizing and draws quote bars
    func makeView() -> NSTextView {
      container.widthTracksTextView = true
      // oxlint-disable-next-line visor/comments -- an NSTextView draws nothing outside its container
      // A code chip reaches this far past a line's edge, and an NSTextView draws nothing outside its container.
      container.lineFragmentPadding = ProseLook.codePad
      layout.addTextContainer(container)
      storage.addLayoutManager(layout)

      let view = StillTextView(frame: .zero, textContainer: container)

      view.isEditable = false
      view.isSelectable = true
      view.isVerticallyResizable = false
      view.isHorizontallyResizable = false
      view.drawsBackground = false
      view.textContainerInset = .zero
      view.isAutomaticLinkDetectionEnabled = false
      view.isAutomaticDataDetectionEnabled = false
      view.isAutomaticQuoteSubstitutionEnabled = false
      view.isAutomaticDashSubstitutionEnabled = false
      view.isAutomaticTextReplacementEnabled = false
      view.isAutomaticSpellingCorrectionEnabled = false
      view.isContinuousSpellCheckingEnabled = false
      view.isGrammarCheckingEnabled = false
      view.smartInsertDeleteEnabled = false
      view.allowsUndo = false
      view.usesFindBar = false
      view.usesFindPanel = false
      view.setContentCompressionResistancePriority(.defaultLow, for: .horizontal)
      view.delegate = self

      return view
    }

    func applyThemeIfNeeded(to view: NSTextView) {
      let current = ThemeStore.shared.theme

      guard appliedTheme != current else { return }

      appliedTheme = current
      view.linkTextAttributes = [.cursor: NSCursor.pointingHand]
      TextSelectionLook.apply(to: view)
    }

    func show(_ spec: SelectableSpec, in view: NSTextView) {
      guard shown !== spec.text else { return }

      if view.selectedRange().length > 0 { view.setSelectedRange(NSRange(location: 0, length: 0)) }

      layout.delegate = spec.text.hasChips ? glyphs : nil
      storage.setAttributedString(spec.text)
      shown = spec.text
      fits = [:]
    }

    // oxlint-disable-next-line visor/comments -- an NSTextContainer that changes size drops the lines it laid out
    /// A view with no size yet keeps the measured width, so being given that width doesn't lay it out again.
    func fit(_ width: CGFloat, in view: NSTextView) -> CGSize {
      let key = Int(exactly: (width * 10).rounded()) ?? -1

      if let known = fits[key] { return known }

      if let shown {
        let globalKey = FitKey(textID: ObjectIdentifier(shown), widthTenths: key)

        if let cached = SelectableLine.globalFits[globalKey], cached.text === shown {
          fits[key] = cached.size

          return cached.size
        }
      }

      let laid = container.size

      container.size = CGSize(width: width, height: .greatestFiniteMagnitude)
      layout.ensureLayout(for: container)

      let used = layout.usedRect(for: container)
      let size = CGSize(width: used.width.rounded(.up), height: used.height.rounded(.up))

      if view.frame.width > 0 { container.size = laid }

      fits[key] = size

      if let shown {
        if SelectableLine.globalFits.count >= 4096 { SelectableLine.globalFits.removeAll(keepingCapacity: true) }

        SelectableLine.globalFits[FitKey(textID: ObjectIdentifier(shown), widthTenths: key)] = (shown, size)
      }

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

// oxlint-disable-next-line visor/comments -- NSTextView scrolls itself into view in setFrameSize and viewDidEndLiveResize
/// An NSTextView scrolls itself into view when its size changes and once a window or sidebar resize ends, which would
/// move the transcript.
private final class StillTextView: NSTextView {
  private var resizing = false

  override func draw(_ dirtyRect: NSRect) {
    guard layoutManager?.delegate != nil else { return super.draw(dirtyRect) }

    drawMentions(in: dirtyRect) { super.draw(dirtyRect) }
  }

  override func setFrameSize(_ size: NSSize) { stayingPut { super.setFrameSize(size) } }

  override func viewDidEndLiveResize() { stayingPut { super.viewDidEndLiveResize() } }

  override func scrollToVisible(_ rect: NSRect) -> Bool { resizing ? false : super.scrollToVisible(rect) }

  private func stayingPut(_ resize: () -> Void) {
    let outer = resizing

    resizing = true
    defer { resizing = outer }

    resize()
  }
}
