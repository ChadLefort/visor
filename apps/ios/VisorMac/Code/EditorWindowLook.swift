import SwiftUI
import WebKit

enum EditorWindowLook {
  static func install(in configuration: WKWebViewConfiguration) {
    configuration.userContentController.addUserScript(
      WKUserScript(
        source: script(WindowLook.shared.opacity), injectionTime: .atDocumentStart, forMainFrameOnly: true))
  }

  static func clear(_ web: WKWebView) {
    // oxlint-disable-next-line visor/comments -- WKWebView has no public setting to stop its opaque background
    // A Mac web view paints an opaque backdrop under its page, and only this key turns it off.
    web.setValue(false, forKey: "drawsBackground")
    web.underPageBackgroundColor = .clear
  }

  static func apply(_ environment: EnvironmentValues, to web: WKWebView) {
    web.evaluateJavaScript(script(environment.accessibilityReduceTransparency ? 1 : WindowLook.shared.opacity))
  }

  private static func script(_ opacity: Double) -> String {
    "document.documentElement.style.setProperty('--window-opacity', '\(Int((opacity * 100).rounded()))%')"
  }
}
