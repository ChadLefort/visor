import VisorKit
import WebKit

final class InlineWebView: ArtifactPageView {
  override init(frame: CGRect, configuration: WKWebViewConfiguration) {
    super.init(frame: frame, configuration: configuration)

    #if os(macOS)
      autoresizingMask = .width
    #else
      autoresizingMask = .flexibleWidth
      // oxlint-disable-next-line visor/comments -- a long press would offer an Open Link that does nothing, as WebKit tells neither the page nor the app when it's chosen
      allowsLinkPreview = false
      scrollView.isScrollEnabled = false
      scrollView.contentInsetAdjustmentBehavior = .never
    #endif
  }

  @available(*, unavailable)
  required init?(coder: NSCoder) { nil }

  // oxlint-disable-next-line visor/comments -- 100vh follows the web view's height, so a page of 100vh plus a margin would grow each time it loaded in its last height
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

    // oxlint-disable-next-line visor/comments -- an inline page opens only a link the owner clicked, and WebKit reports one opened from its menu like one a script clicks
    override var refusedMenuItems: Set<String> {
      super.refusedMenuItems.union([
        "WKMenuItemIdentifierOpenLink", "WKMenuItemIdentifierOpenLinkInNewWindow",
        "WKMenuItemIdentifierOpenImageInNewWindow", "WKMenuItemIdentifierOpenMediaInNewWindow",
        "WKMenuItemIdentifierDownloadLinkedFile", "WKMenuItemIdentifierDownloadImage",
        "WKMenuItemIdentifierDownloadMedia",
      ])
    }

    // oxlint-disable-next-line visor/comments -- WebKit keeps every wheel event, so the page gets only sideways swipes and ones over a box that can still scroll, or the transcript stops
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

// oxlint-disable-next-line visor/comments -- the page posts reports to its own window; this listens from a world its scripts can't reach, so only links the owner clicked leave the app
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

    // oxlint-disable-next-line visor/comments -- no content security policy covers WebRTC, and the server takes it only from the page itself, while a frame inside has its own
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
