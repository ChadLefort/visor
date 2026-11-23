import SwiftUI
import VisorKit
import WebKit

/// A site in a web view of its own, laid out as the browser's layout asks.
struct SiteWebView: UIViewRepresentable {
  let browser: SiteBrowser
  let client: VisorClient

  final class Coordinator: NSObject, WKNavigationDelegate, WKScriptMessageHandler {
    let browser: SiteBrowser
    let authority: Data?

    init(browser: SiteBrowser, authority: Data?) {
      self.browser = browser
      self.authority = authority
    }

    func webView(
      _ webView: WKWebView, decidePolicyFor action: WKNavigationAction, preferences: WKWebpagePreferences
    ) async -> (WKNavigationActionPolicy, WKWebpagePreferences) {
      preferences.preferredContentMode = browser.layout.contentMode

      return (.allow, preferences)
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

      browser.notice = text
    }

    func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: any Error) {
      failed(error)
    }

    func webView(
      _ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: any Error
    ) {
      failed(error)
    }

    // A load the page itself replaced, like a link tapped while another loads, isn't a failure.
    private func failed(_ error: any Error) {
      guard (error as NSError).code != NSURLErrorCancelled else { return }

      browser.problem = error.localizedDescription
    }

    func webView(
      _ webView: WKWebView, respondTo challenge: URLAuthenticationChallenge
    ) async -> (URLSession.AuthChallengeDisposition, URLCredential?) {
      ServerTrust.answer(challenge, authority: authority)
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

  func makeUIView(context: Context) -> WKWebView {
    let configuration = WKWebViewConfiguration()

    configuration.websiteDataStore = Self.storage
    #if DEBUG
      configuration.userContentController.add(context.coordinator, name: SiteBrowser.errorHandler)
    #endif

    let web = WKWebView(frame: .zero, configuration: configuration)

    web.navigationDelegate = context.coordinator
    web.allowsBackForwardNavigationGestures = true
    #if DEBUG
      web.isInspectable = true
    #endif
    browser.attach(web, client: client)

    return web
  }

  func updateUIView(_ web: WKWebView, context: Context) {}

  static func dismantleUIView(_ web: WKWebView, coordinator: Coordinator) {
    #if DEBUG
      web.configuration.userContentController.removeScriptMessageHandler(forName: SiteBrowser.errorHandler)
    #endif
  }
}
