import OSLog
import SwiftUI
import VisorKit
import WebKit

/// Each step of a site's load, in debug builds, for `log stream` against the phone.
enum SiteLog {
  #if DEBUG
    private static let log = Logger(subsystem: "visor", category: "browser")
  #endif

  // The host and path only: a mirror's address carries a ticket.
  private static func place(_ url: URL?) -> String {
    url.map { "\($0.host() ?? "")\($0.port.map { ":\($0)" } ?? "")\($0.path())" } ?? "-"
  }

  static func step(_ name: String, _ url: URL?) {
    #if DEBUG
      log.debug("\(name, privacy: .public) \(place(url), privacy: .public)")
    #endif
  }

  static func failed(_ error: NSError, _ url: URL?) {
    #if DEBUG
      log.error(
        "fail \(place(url), privacy: .public) \(error.domain, privacy: .public) \(error.code) \(error.localizedDescription, privacy: .public)"
      )
    #endif
  }

  static func rewrite(_ note: String) {
    #if DEBUG
      log.debug("rewrite \(note, privacy: .public)")
    #endif
  }

  static func trust(_ note: String) {
    #if DEBUG
      log.debug("trust \(note, privacy: .public)")
    #endif
  }

}

/// Holds the site's web view: the screen's size for the phone layout, and for the desktop one a
/// laptop's width, scaled down to fit the screen's, so the page measures and lays out as on a laptop.
final class SiteFrame: UIView {
  static let desktopWidth: CGFloat = 1440

  let web: WKWebView
  var desktop = false {
    didSet { if desktop != oldValue { setNeedsLayout() } }
  }

  init(web: WKWebView) {
    self.web = web
    super.init(frame: .zero)
    addSubview(web)
  }

  @available(*, unavailable)
  required init?(coder: NSCoder) { fatalError("Not from a storyboard") }

  override func layoutSubviews() {
    super.layoutSubviews()

    // The phone layout runs under the glass bar and insets itself; a scaled page would scale those
    // insets too, so the desktop one starts below the bar instead.
    let area = desktop ? bounds.inset(by: UIEdgeInsets(top: safeAreaInsets.top, left: 0, bottom: 0, right: 0)) : bounds
    let scale = desktop && area.width > 0 ? area.width / Self.desktopWidth : 1

    web.transform = .identity
    web.bounds = CGRect(x: 0, y: 0, width: area.width / scale, height: area.height / scale)
    web.center = CGPoint(x: area.midX, y: area.midY)
    web.transform = CGAffineTransform(scaleX: scale, y: scale)
  }

  override func safeAreaInsetsDidChange() {
    super.safeAreaInsetsDidChange()
    setNeedsLayout()
  }
}

/// A site in a web view of its own, laid out as the browser's layout asks.
struct SiteWebView: UIViewRepresentable {
  let browser: SiteBrowser
  let client: VisorClient

  final class Coordinator: NSObject, WKNavigationDelegate, WKScriptMessageHandler {
    let browser: SiteBrowser
    let authority: Data?
    /// The navigation under way. A cancelled one counts as a failure unless a newer one replaced it.
    private var current: WKNavigation?
    private var waiting: Task<Void, Never>?

    init(browser: SiteBrowser, authority: Data?) {
      self.browser = browser
      self.authority = authority
    }

    func webView(
      _ webView: WKWebView, decidePolicyFor action: WKNavigationAction, preferences: WKWebpagePreferences
    ) async -> (WKNavigationActionPolicy, WKWebpagePreferences) {
      preferences.preferredContentMode = browser.layout.contentMode
      SiteLog.step("decide", action.request.url)

      return (.allow, preferences)
    }

    // A page that doesn't answer in time says so, instead of staying blank.
    func webView(_ webView: WKWebView, didStartProvisionalNavigation navigation: WKNavigation!) {
      current = navigation
      browser.trust = nil
      SiteLog.step("start", webView.url)
      waiting?.cancel()
      waiting = Task { [weak self, weak webView] in
        try? await Task.sleep(for: SiteLoadFailure.timeout)

        guard let self, let webView, !Task.isCancelled, current === navigation else { return }

        current = nil
        webView.stopLoading()
        SiteLog.step("timed out", webView.url)
        browser.fail(SiteLoadFailure(timedOutAt: webView.url))
      }
    }

    func webView(_ webView: WKWebView, didReceiveServerRedirectForProvisionalNavigation navigation: WKNavigation!) {
      SiteLog.step("redirect", webView.url)
    }

    func webView(_ webView: WKWebView, didCommit navigation: WKNavigation!) {
      waiting?.cancel()
      SiteLog.step("commit", webView.url)
    }

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
      waiting?.cancel()
      SiteLog.step("finish", webView.url)
    }

    // A site's error page still shows, under a banner that says what went wrong.
    func webView(
      _ webView: WKWebView, decidePolicyFor response: WKNavigationResponse
    ) async -> WKNavigationResponsePolicy {
      guard response.isForMainFrame, let http = response.response as? HTTPURLResponse else { return .allow }

      let status = http.statusCode

      browser.refused = status == 401
      browser.notice =
        status >= 400 ? "It answered \(status), \(HTTPURLResponse.localizedString(forStatusCode: status))." : nil

      return .allow
    }

    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
      guard let text = message.body as? String else { return }

      #if DEBUG
        if message.name == SiteOrigins.rewriteHandler { return SiteLog.rewrite(text) }
      #endif

      browser.notice = text
    }

    func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: any Error) {
      failed(navigation, error, webView)
    }

    func webView(
      _ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: any Error
    ) {
      failed(navigation, error, webView)
    }

    // Only a load a newer one replaced, like a link tapped while another loads, isn't a failure.
    private func failed(_ navigation: WKNavigation?, _ error: any Error, _ webView: WKWebView) {
      let error = error as NSError
      let url = (error.userInfo[NSURLErrorFailingURLErrorKey] as? URL) ?? webView.url

      SiteLog.failed(error, url)

      guard navigation === current else { return }

      waiting?.cancel()
      current = nil
      browser.fail(SiteLoadFailure(error, url: url))
    }

    func webView(
      _ webView: WKWebView, respondTo challenge: URLAuthenticationChallenge
    ) async -> (URLSession.AuthChallengeDisposition, URLCredential?) {
      let verdict = ServerTrust.judge(challenge, authority: authority)

      SiteLog.trust(verdict.note)
      browser.trust = verdict.note

      // WebKit may never report a certificate iOS turns down, and the page would just stay blank.
      if verdict.rejected {
        current = nil
        waiting?.cancel()
        browser.fail(SiteLoadFailure(untrusted: challenge.protectionSpace.host, because: verdict.note))

        return (.cancelAuthenticationChallenge, nil)
      }

      return (verdict.disposition, verdict.credential)
    }
  }

  /// Sites keep their sign-ins across launches, apart from Visor's own hosted pages.
  private static let storage = WKWebsiteDataStore(
    forIdentifier: UUID(
      uuid: (0x56, 0x49, 0x53, 0x4F, 0x52, 0x2D, 0x53, 0x49, 0x54, 0x45, 0x53, 0x2D, 0x57, 0x45, 0x42, 0x31)))

  /// Forgets what the sites kept, for whoever signs in next.
  static func forgetStorage() async {
    await storage.removeData(ofTypes: WKWebsiteDataStore.allWebsiteDataTypes(), modifiedSince: .distantPast)
  }

  func makeCoordinator() -> Coordinator { Coordinator(browser: browser, authority: client.server.authority) }

  func makeUIView(context: Context) -> SiteFrame {
    let configuration = WKWebViewConfiguration()

    configuration.websiteDataStore = Self.storage
    #if DEBUG
      configuration.userContentController.add(context.coordinator, name: SiteBrowser.errorHandler)
      configuration.userContentController.add(context.coordinator, name: SiteOrigins.rewriteHandler)
    #endif

    let web = WKWebView(frame: .zero, configuration: configuration)

    web.navigationDelegate = context.coordinator
    web.allowsBackForwardNavigationGestures = true
    // The theme's background until the page paints its own, instead of a white flash while it loads.
    web.isOpaque = false
    web.backgroundColor = UIColor(Palette.bg)
    web.scrollView.backgroundColor = UIColor(Palette.bg)
    web.underPageBackgroundColor = UIColor(Palette.bg)
    #if DEBUG
      web.isInspectable = true
    #endif
    browser.attach(web, client: client)

    let frame = SiteFrame(web: web)

    frame.backgroundColor = UIColor(Palette.bg)

    return frame
  }

  func updateUIView(_ frame: SiteFrame, context: Context) {
    frame.desktop = browser.layout == .desktop
  }

  static func dismantleUIView(_ frame: SiteFrame, coordinator: Coordinator) {
    #if DEBUG
      frame.web.configuration.userContentController.removeScriptMessageHandler(forName: SiteBrowser.errorHandler)
      frame.web.configuration.userContentController.removeScriptMessageHandler(forName: SiteOrigins.rewriteHandler)
    #endif
  }
}
