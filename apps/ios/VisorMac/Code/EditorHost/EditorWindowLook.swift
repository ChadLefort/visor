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

  private static let applied = NSMapTable<WKWebView, NSString>.weakToStrongObjects()

  static func apply(_ environment: EnvironmentValues, to web: WKWebView) {
    let look = script(environment) as NSString

    guard applied.object(forKey: web) != look else { return }

    applied.setObject(look, forKey: web)
    web.evaluateJavaScript(look as String)
  }

  static func reapply(_ environment: EnvironmentValues, to web: WKWebView) {
    applied.removeObject(forKey: web)
    apply(environment, to: web)
  }

  // oxlint-disable-next-line visor/comments -- React 19 strips <html>'s attributes on hydration
  private static func script(_ environment: EnvironmentValues) -> String {
    let opacity = environment.accessibilityReduceTransparency ? 1 : WindowLook.shared.opacity
    let percent = Int((opacity * 100).rounded())

    return """
      (() => {
        const apply = () => {
          const root = document.documentElement;
          if (!root) return;
          const { translucent, opacity } = window.visorWindowLook;
          if (root.hasAttribute('data-window-translucent') !== translucent) {
            root.toggleAttribute('data-window-translucent', translucent);
          }
          if (root.style.getPropertyValue('--window-opacity') !== opacity) {
            root.style.setProperty('--window-opacity', opacity);
          }
        };
        const watch = () => {
          const observer = window.visorWindowLookWatch;
          observer.disconnect();
          apply();
          observer.observe(document, { childList: true });
          if (document.documentElement) {
            observer.observe(document.documentElement, {
              attributes: true, attributeFilter: ['style', 'data-window-translucent'],
            });
          }
        };
        window.visorWindowLook = { translucent: \(percent < 100), opacity: '\(percent)%' };
        window.visorWindowLookWatch ??= new MutationObserver(watch);
        watch();
      })()
      """
  }
}
