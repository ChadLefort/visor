import VisorKit
import WebKit

final class InlineWebView: ArtifactPageView {
  override init(frame: CGRect, configuration: WKWebViewConfiguration) {
    super.init(frame: frame, configuration: configuration)

    #if os(macOS)
      autoresizingMask = .width
    #else
      autoresizingMask = .flexibleWidth
      // oxlint-disable-next-line visor/comments -- WebKit tells the page and the app nothing when Open Link is chosen
      // The menu of a long press would offer an Open Link that does nothing.
      allowsLinkPreview = false
      scrollView.isScrollEnabled = false
      scrollView.contentInsetAdjustmentBehavior = .never
    #endif
  }

  @available(*, unavailable)
  required init?(coder: NSCoder) { nil }

  // oxlint-disable-next-line visor/comments -- CSS viewport units follow the web view's height
  // A page of 100vh plus a margin would be taller than its last height each time it loaded in that height.
  @discardableResult
  override func load(_ request: URLRequest) -> WKNavigation? {
    frame.size.height = InlineArtifactRules.shared.startHeight

    return super.load(request)
  }

  #if os(macOS)
    private(set) var holdsFocus = false
    private var room = (up: false, down: false)
    private var takesWheel: Bool?

    fileprivate func heard(_ told: [String: Any]) {
      if let focused = told["focused"] as? Bool { holdsFocus = focused }

      if let up = told["up"] as? Bool, let down = told["down"] as? Bool { room = (up, down) }

      if told["leave"] != nil, let window, window.firstResponder === self {
        window.makeFirstResponder(enclosingScrollView?.documentView)
      }
    }

    // oxlint-disable-next-line visor/comments -- WebKit reports a link opened from its menu as it reports one a script clicks
    // An inline page opens only a link the owner clicked, and WebKit doesn't say who chose this one.
    override var refusedMenuItems: Set<String> {
      super.refusedMenuItems.union([
        "WKMenuItemIdentifierOpenLink", "WKMenuItemIdentifierOpenLinkInNewWindow",
        "WKMenuItemIdentifierOpenImageInNewWindow", "WKMenuItemIdentifierOpenMediaInNewWindow",
        "WKMenuItemIdentifierDownloadLinkedFile", "WKMenuItemIdentifierDownloadImage",
        "WKMenuItemIdentifierDownloadMedia",
      ])
    }

    // oxlint-disable-next-line visor/comments -- WebKit takes the wheel even when a page has nowhere to scroll
    // WebKit keeps every wheel event, so the transcript would stop under the pointer. The page gets a swipe sideways,
    // and one over a box of its own that can still scroll that way.
    override func scrollWheel(with event: NSEvent) {
      if event.phase == .began || (event.phase.isEmpty && event.momentumPhase.isEmpty) { takesWheel = nil }

      let (across, down) = (event.scrollingDeltaX, event.scrollingDeltaY)

      if takesWheel == nil, across != 0 || down != 0 {
        takesWheel = abs(across) > abs(down) || (down > 0 ? room.up : room.down)
      }

      if takesWheel == true { super.scrollWheel(with: event) } else { nextResponder?.scrollWheel(with: event) }
    }
  #endif
}

// oxlint-disable-next-line visor/comments -- how WebKit's content worlds and message events meet
/// The page posts its reports to its own window, as it would to a web page around it. This listens there from a world
/// the page's scripts can't reach, so only a link the owner clicked leaves the app.
final class InlineArtifactReports: NSObject, WKScriptMessageHandler {
  private static let name = "visorInlineArtifact"
  private weak var page: InlineArtifactPage?

  init(page: InlineArtifactPage) { self.page = page }

  func listen(in content: WKUserContentController) {
    content.add(self, contentWorld: .defaultClient, name: Self.name)
    run(InlineArtifactScript.reports, in: content)
    #if os(macOS)
      run(InlineArtifactScript.focusAndWheel, in: content)
    #endif

    // oxlint-disable-next-line visor/comments -- no content security policy covers WebRTC, and each frame has its own copy
    // The server takes WebRTC from the page itself, but a frame inside has its own.
    content.addUserScript(
      WKUserScript(
        source: """
          for (const name of ['RTCPeerConnection', 'webkitRTCPeerConnection']) {
            Object.defineProperty(window, name, { value: undefined });
          }
          """, injectionTime: .atDocumentStart, forMainFrameOnly: false, in: .page))
  }

  private func run(_ source: String, in content: WKUserContentController) {
    content.addUserScript(
      WKUserScript(
        source: "(() => { const app = webkit.messageHandlers.\(Self.name);\n\(source)\n})();",
        injectionTime: .atDocumentStart, forMainFrameOnly: true, in: .defaultClient))
  }

  func userContentController(_ content: WKUserContentController, didReceive message: WKScriptMessage) {
    guard let told = message.body as? [String: Any] else { return }

    if let height = told["height"] as? Double { page?.fit(height, wide: told["wide"] as? Bool == true) }

    if let link = told["link"] as? String { page?.click(link, for: .seconds(1)) }

    #if os(macOS)
      (message.webView as? InlineWebView)?.heard(told)
    #endif
  }
}
