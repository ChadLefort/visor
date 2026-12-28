import SwiftUI
import VisorKit

#if os(macOS)
  typealias InlineHostView = NSView
#else
  typealias InlineHostView = UIView
#endif

extension InlineHostView {
  var isSeen: Bool {
    #if os(macOS)
      window != nil && !isHiddenOrHasHiddenAncestor && !visibleRect.isEmpty
    #else
      // oxlint-disable-next-line visor/comments -- UICollectionView hides a cell it keeps for reuse and leaves it in its window
      // The transcript keeps the cells that scrolled away, hidden, in its window.
      window != nil && !sequence(first: self, next: \.superview).contains(where: \.isHidden)
    #endif
  }
}

// oxlint-disable-next-line visor/comments -- the Mac transcript builds rows far off screen to measure them
/// Where a row draws its page. The page opens once the owner can see it, since rows are also built only to measure them.
final class InlineArtifactHost: InlineHostView {
  private let page: InlineArtifactPage
  private let pages: InlineArtifactPages
  private var client: VisorClient

  init(page: InlineArtifactPage, pages: InlineArtifactPages, client: VisorClient) {
    self.page = page
    self.pages = pages
    self.client = client
    super.init(frame: .zero)
    page.host = self
    #if os(iOS)
      holdsSwipeBack()
    #endif
  }

  @available(*, unavailable)
  required init?(coder: NSCoder) { nil }

  func use(_ client: VisorClient) {
    self.client = client
    page.use(client)
  }

  func openIfSeen() {
    guard page.host === self, page.load.problem == nil, !bounds.isEmpty, isSeen else { return }

    let web = page.webView(for: client)

    if web.superview !== self {
      web.frame = CGRect(x: 0, y: 0, width: bounds.width, height: web.frame.height)
      addSubview(web)
      pages.opened(page)
    }

    page.takeReport()
  }

  func empty() {
    for web in subviews { web.removeFromSuperview() }
  }

  #if os(macOS)
    override var isFlipped: Bool { true }

    // oxlint-disable-next-line visor/comments -- AppKit lays a new row out before the transcript puts it in its place
    // A new row is laid out before the transcript puts it in its place.
    override func layout() {
      super.layout()
      DispatchQueue.main.async { [weak self] in self?.openIfSeen() }
    }
  #else
    private weak var held: UINavigationController?

    override func layoutSubviews() {
      super.layoutSubviews()
      openIfSeen()
    }

    override func didMoveToWindow() {
      super.didMoveToWindow()

      if window == nil { letSwipesBack() } else { openIfSeen() }
    }

    private func holdsSwipeBack() {
      let press = UILongPressGestureRecognizer(target: self, action: #selector(touched))

      press.minimumPressDuration = 0
      press.cancelsTouchesInView = false
      press.delegate = self
      addGestureRecognizer(press)
    }

    // oxlint-disable-next-line visor/comments -- iOS 26 goes back on a swipe anywhere on a navigation stack's content
    // iOS goes back on a swipe anywhere on a chat, which would take the drag of a slider. Its edge still goes back.
    @objc private func touched(_ press: UIGestureRecognizer) {
      switch press.state {
      case .began:
        held =
          sequence(first: self as UIResponder, next: \.next).lazy.compactMap { $0 as? UINavigationController }.first
        held?.interactiveContentPopGestureRecognizer?.isEnabled = false
      case .ended, .cancelled, .failed: letSwipesBack()
      default: break
      }
    }

    private func letSwipesBack() {
      held?.interactiveContentPopGestureRecognizer?.isEnabled = true
      held = nil
    }
  #endif
}

#if os(iOS)
  extension InlineArtifactHost: UIGestureRecognizerDelegate {
    func gestureRecognizer(
      _ gesture: UIGestureRecognizer, shouldRecognizeSimultaneouslyWith other: UIGestureRecognizer
    ) -> Bool { true }
  }
#endif

struct InlineArtifactFrame {
  let page: InlineArtifactPage
  let pages: InlineArtifactPages
  let client: VisorClient

  private func makeHost() -> InlineArtifactHost { InlineArtifactHost(page: page, pages: pages, client: client) }
}

#if os(macOS)
  extension InlineArtifactFrame: NSViewRepresentable {
    func makeNSView(context: Context) -> InlineArtifactHost { makeHost() }

    func updateNSView(_ host: InlineArtifactHost, context: Context) { host.use(client) }

    static func dismantleNSView(_ host: InlineArtifactHost, coordinator: ()) { host.empty() }
  }
#else
  extension InlineArtifactFrame: UIViewRepresentable {
    func makeUIView(context: Context) -> InlineArtifactHost { makeHost() }

    func updateUIView(_ host: InlineArtifactHost, context: Context) { host.use(client) }

    static func dismantleUIView(_ host: InlineArtifactHost, coordinator: ()) { host.empty() }
  }
#endif
