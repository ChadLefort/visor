import AppKit
import SwiftUI
import VisorKit
import WebKit

struct SiteWebView: NSViewRepresentable {
  let browser: SiteBrowser
  let client: VisorClient
  let linkedHosts: Set<String>

  func makeCoordinator() -> Coordinator { Coordinator(browser: browser, authority: client.server.authority) }

  func makeNSView(context: Context) -> WKWebView {
    let web = WKWebView(frame: .zero, configuration: context.coordinator.configuration())

    web.navigationDelegate = context.coordinator
    web.uiDelegate = context.coordinator
    web.allowsBackForwardNavigationGestures = true
    web.allowsMagnification = true
    #if DEBUG
      web.isInspectable = true
    #endif
    browser.attach(web, client: client, linkedHosts: linkedHosts)

    return web
  }

  func updateNSView(_ web: WKWebView, context: Context) {
    web.underPageBackgroundColor = NSColor(Palette.bg)
  }

  static func dismantleNSView(_ web: WKWebView, coordinator: Coordinator) {
    coordinator.release(web)
  }
}

extension SiteWebView.Coordinator: WKUIDelegate {
  func webView(
    _ webView: WKWebView, createWebViewWith configuration: WKWebViewConfiguration, for action: WKNavigationAction,
    windowFeatures: WKWindowFeatures
  ) -> WKWebView? {
    if action.targetFrame == nil { webView.load(action.request) }

    return nil
  }

  func webView(
    _ webView: WKWebView, runJavaScriptAlertPanelWithMessage message: String, initiatedByFrame frame: WKFrameInfo
  ) async {
    _ = await ask(message, from: frame, in: webView, buttons: ["OK"])
  }

  func webView(
    _ webView: WKWebView, runJavaScriptConfirmPanelWithMessage message: String, initiatedByFrame frame: WKFrameInfo
  ) async -> Bool {
    await ask(message, from: frame, in: webView, buttons: ["OK", "Cancel"]) == .alertFirstButtonReturn
  }

  func webView(
    _ webView: WKWebView, runOpenPanelWith parameters: WKOpenPanelParameters, initiatedByFrame frame: WKFrameInfo
  ) async -> [URL]? {
    guard let window = webView.window else { return nil }

    let panel = NSOpenPanel()

    panel.canChooseFiles = true
    panel.canChooseDirectories = parameters.allowsDirectories
    panel.allowsMultipleSelection = parameters.allowsMultipleSelection

    return await panel.beginSheetModal(for: window) == .OK ? panel.urls : nil
  }

  private func ask(
    _ message: String, from frame: WKFrameInfo, in webView: WKWebView, buttons: [String]
  ) async -> NSApplication.ModalResponse {
    let alert = NSAlert()

    alert.messageText = "\(frame.securityOrigin.host) says"
    alert.informativeText = message
    for button in buttons { alert.addButton(withTitle: button) }

    guard let window = webView.window else { return .abort }

    return await alert.beginSheetModal(for: window)
  }
}
