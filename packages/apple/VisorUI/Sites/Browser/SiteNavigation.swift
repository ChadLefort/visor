import OSLog
import SwiftUI
import VisorKit
import WebKit

enum SiteLog {
  private static let log = Log.browser

  private static func place(_ url: URL?) -> String {
    url.map { $0.hostAndPort + Log.safePath($0) } ?? "-"
  }

  static func step(_ name: String, _ url: URL?) {
    #if DEBUG
      log.debug("\(name, privacy: .public) \(place(url), privacy: .public)")
    #endif
  }

  static func failed(_ error: NSError, _ url: URL?) {
    if error.domain == NSURLErrorDomain, error.code == NSURLErrorCancelled { return }

    Diagnostics.recordFailure(
      category: .browser,
      area: "page",
      kind: "\(error.domain)(\(error.code))",
      code: error.code,
      message: "fail \(place(url)) \(error.domain)(\(error.code))"
    )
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

extension SiteWebView {
  final class Coordinator: NSObject, WKNavigationDelegate, WKScriptMessageHandler {
    let browser: SiteBrowser
    let authority: Data?
    private var current: WKNavigation?
    private var waiting: Task<Void, Never>?

    init(browser: SiteBrowser, authority: Data?) {
      self.browser = browser
      self.authority = authority
    }

    func configuration() -> WKWebViewConfiguration {
      let configuration = WKWebViewConfiguration()

      configuration.websiteDataStore = SiteWebView.storage
      #if DEBUG
        configuration.userContentController.add(self, name: SiteBrowser.errorHandler)
        configuration.userContentController.add(self, name: SiteOrigins.rewriteHandler)
      #endif

      return configuration
    }

    func release(_ web: WKWebView) {
      #if DEBUG
        web.configuration.userContentController.removeScriptMessageHandler(forName: SiteBrowser.errorHandler)
        web.configuration.userContentController.removeScriptMessageHandler(forName: SiteOrigins.rewriteHandler)
      #endif
    }

    func webView(
      _ webView: WKWebView, decidePolicyFor action: WKNavigationAction, preferences: WKWebpagePreferences
    ) async -> (WKNavigationActionPolicy, WKWebpagePreferences) {
      preferences.preferredContentMode = browser.layout.contentMode
      SiteLog.step("decide", action.request.url)

      return (.allow, preferences)
    }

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
      let verdict = ServerTrust.judge(challenge, authority: authority, for: browser.anchoredHosts)

      SiteLog.trust(verdict.note)
      browser.trust = verdict.note

      // oxlint-disable-next-line visor/comments -- WebKit may not report a certificate iOS rejects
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

  static let storage = WKWebsiteDataStore(
    forIdentifier: UUID(
      uuid: (0x56, 0x49, 0x53, 0x4F, 0x52, 0x2D, 0x53, 0x49, 0x54, 0x45, 0x53, 0x2D, 0x57, 0x45, 0x42, 0x31)))

  static func forgetStorage() async {
    await storage.removeData(ofTypes: WKWebsiteDataStore.allWebsiteDataTypes(), modifiedSince: .distantPast)
  }
}
