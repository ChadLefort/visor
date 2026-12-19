import WebKit

final class BrowserTabWindows: NSObject, WKUIDelegate {
  private let site: SiteWebView.Coordinator
  private let opens: (WKWebViewConfiguration) -> WKWebView?
  private let closes: (WKWebView) -> Void

  init(
    site: SiteWebView.Coordinator, opens: @escaping (WKWebViewConfiguration) -> WKWebView?,
    closes: @escaping (WKWebView) -> Void
  ) {
    self.site = site
    self.opens = opens
    self.closes = closes
  }

  func webView(
    _ webView: WKWebView, createWebViewWith configuration: WKWebViewConfiguration, for action: WKNavigationAction,
    windowFeatures: WKWindowFeatures
  ) -> WKWebView? {
    opens(configuration)
  }

  func webViewDidClose(_ webView: WKWebView) { closes(webView) }

  func webView(
    _ webView: WKWebView, runJavaScriptAlertPanelWithMessage message: String, initiatedByFrame frame: WKFrameInfo
  ) async {
    await site.webView(webView, runJavaScriptAlertPanelWithMessage: message, initiatedByFrame: frame)
  }

  func webView(
    _ webView: WKWebView, runJavaScriptConfirmPanelWithMessage message: String, initiatedByFrame frame: WKFrameInfo
  ) async -> Bool {
    await site.webView(webView, runJavaScriptConfirmPanelWithMessage: message, initiatedByFrame: frame)
  }

  func webView(
    _ webView: WKWebView, runOpenPanelWith parameters: WKOpenPanelParameters, initiatedByFrame frame: WKFrameInfo
  ) async -> [URL]? {
    await site.webView(webView, runOpenPanelWith: parameters, initiatedByFrame: frame)
  }
}
