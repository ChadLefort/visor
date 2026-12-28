import VisorKit
import WebKit

final class InlineWebView: WKWebView {
  override init(frame: CGRect, configuration: WKWebViewConfiguration) {
    super.init(frame: frame, configuration: configuration)

    #if os(macOS)
      autoresizingMask = .width
    #else
      autoresizingMask = .flexibleWidth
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
    private(set) var typing = false
    private var room = (up: false, down: false)
    private var takesWheel: Bool?

    fileprivate func heard(_ told: [String: Any]) {
      if let typing = told["typing"] as? Bool { self.typing = typing }

      if let up = told["up"] as? Bool, let down = told["down"] as? Bool { room = (up, down) }

      if told["leave"] != nil, let window, window.firstResponder === self {
        window.makeFirstResponder(enclosingScrollView?.documentView)
      }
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
    run(Self.reports, in: content)
    #if os(macOS)
      run(Self.keysAndWheel, in: content)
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

  private static var reports: String {
    """
    addEventListener('message', ({ data }) => {
      const { height, wide, leave } = data?.\(InlineArtifactRules.shared.message) ?? {};
      if (typeof height === 'number') app.postMessage({ height, wide: wide === true });
      if (leave === true) app.postMessage({ leave });
    });
    for (const name of ['click', 'auxclick', 'contextmenu']) {
      addEventListener(name, (event) => {
        const link = event.composedPath().find((at) => at instanceof Element && at.matches('a, area') && at.href);
        const url = link && URL.parse(link.href.baseVal ?? link.href, document.baseURI);
        if (event.isTrusted && url) app.postMessage({ link: url.href, menu: name === 'contextmenu' });
      }, true);
    }
    """
  }

  #if os(macOS)
    private static let keysAndWheel = """
      const buttons = ['range', 'checkbox', 'radio', 'button', 'submit', 'reset', 'color', 'file', 'image'];
      const fields = `input${buttons.map((type) => `:not([type=${type}])`).join('')}, textarea, select`;
      const typing = () => {
        const at = document.activeElement;
        app.postMessage({ typing: Boolean(at?.isContentEditable || at?.matches(fields)) });
      };
      typing();
      for (const name of ['focusin', 'focusout', 'click']) addEventListener(name, typing, true);

      let box;
      const scrolls = (at) => at.scrollHeight > at.clientHeight && /auto|scroll/.test(getComputedStyle(at).overflowY);
      const room = () => app.postMessage({
        up: Boolean(box) && box.scrollTop > 0,
        down: Boolean(box) && box.scrollTop + box.clientHeight < box.scrollHeight - 1,
      });
      room();
      addEventListener('pointerover', ({ target }) => {
        box = target;
        while (box && !scrolls(box)) box = box.parentElement;
        room();
      }, true);
      addEventListener('scroll', ({ target }) => { if (target === box) room(); }, true);
      """
  #endif

  func userContentController(_ content: WKUserContentController, didReceive message: WKScriptMessage) {
    guard let told = message.body as? [String: Any] else { return }

    if let height = told["height"] as? Double { page?.fit(height, wide: told["wide"] as? Bool == true) }

    // oxlint-disable-next-line visor/comments -- a click on a menu item sends the page no event
    // Choosing Open Link in the menu tells the page nothing, so the link waits while the menu is read.
    if let link = told["link"] as? String {
      page?.click(link, for: told["menu"] as? Bool == true ? .seconds(30) : .seconds(1))
    }

    #if os(macOS)
      (message.webView as? InlineWebView)?.heard(told)
    #endif
  }
}
