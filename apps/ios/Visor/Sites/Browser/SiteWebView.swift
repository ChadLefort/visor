import SwiftUI
import UIKit
import VisorKit
import WebKit

struct SiteWebView: UIViewRepresentable {
  let browser: SiteBrowser
  let client: VisorClient
  let linkedHosts: Set<String>
  let desktop: DesktopZoom
  let screen: CGSize?

  func makeCoordinator() -> Coordinator { Coordinator(browser: browser, authority: client.server.authority) }

  func makeUIView(context: Context) -> SiteFrame {
    let web = WKWebView(frame: .zero, configuration: context.coordinator.configuration())

    web.navigationDelegate = context.coordinator
    web.allowsBackForwardNavigationGestures = true
    web.isOpaque = false
    #if DEBUG
      web.isInspectable = true
    #endif
    browser.attach(web, client: client, linkedHosts: linkedHosts)

    let frame = SiteFrame(web: web, desktop: desktop)

    frame.screen = screen

    return frame
  }

  func updateUIView(_ frame: SiteFrame, context: Context) {
    // The theme's background until the page paints its own, instead of a white flash while it loads.
    let background = UIColor(Palette.bg)

    frame.screen = screen
    frame.backgroundColor = background
    frame.web.backgroundColor = background
    frame.web.scrollView.backgroundColor = background
    frame.web.underPageBackgroundColor = background
  }

  static func dismantleUIView(_ frame: SiteFrame, coordinator: Coordinator) {
    coordinator.release(frame.web)
  }
}
