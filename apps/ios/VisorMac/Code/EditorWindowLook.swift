import SwiftUI
import WebKit

enum EditorWindowLook {
  static func install(_ environment: EnvironmentValues, in configuration: WKWebViewConfiguration) {
    configuration.userContentController.addUserScript(
      WKUserScript(source: script(environment), injectionTime: .atDocumentStart, forMainFrameOnly: true))
  }

  static func clear(_ web: WKWebView) {
    // oxlint-disable-next-line visor/comments -- WKWebView has no public setting to stop its opaque background
    // A Mac web view paints an opaque backdrop under its page, and only this key turns it off.
    web.setValue(false, forKey: "drawsBackground")
    web.underPageBackgroundColor = .clear
  }

  static func apply(_ environment: EnvironmentValues, to web: WKWebView) {
    web.evaluateJavaScript(script(environment))
  }

  private static func script(_ environment: EnvironmentValues) -> String {
    let opacity = environment.accessibilityReduceTransparency ? 1 : WindowLook.shared.opacity
    let percent = Int((opacity * 100).rounded())

    return """
      (() => {
        const root = document.documentElement;
        root.toggleAttribute('data-window-translucent', \(percent < 100));
        root.style.setProperty('--window-opacity', '\(percent)%');
      })()
      """
  }
}
