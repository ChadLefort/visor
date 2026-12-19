import AppKit
import SwiftUI
import VisorKit
import WebKit

@Observable
final class BrowserTab: Identifiable {
  let id = UUID()
  let page: SiteBrowser
  private(set) var favicon: NSImage?
  @ObservationIgnored let web: WKWebView
  @ObservationIgnored private let navigation: SiteWebView.Coordinator
  @ObservationIgnored private let windows: BrowserTabWindows
  @ObservationIgnored private let ownsConfiguration: Bool
  @ObservationIgnored private var iconPage: URL?

  // oxlint-disable-next-line visor/comments -- WebKit requires a popup's web view to use the configuration it passes
  /// A tab a page opens (window.open, target=_blank) is built on the configuration WebKit hands over, which keeps
  /// window.opener and lets WebKit load the page into it.
  init(
    _ reach: BrowserReach, url: URL?, opened: WKWebViewConfiguration? = nil,
    opens: @escaping (WKWebViewConfiguration) -> WKWebView?, closes: @escaping (WKWebView) -> Void
  ) {
    let page = SiteBrowser(site: nil, start: url, layout: .desktop)
    let navigation = SiteWebView.Coordinator(browser: page, authority: reach.client.server.authority)
    let web = WKWebView(frame: .zero, configuration: opened ?? navigation.configuration())
    let windows = BrowserTabWindows(site: navigation, opens: opens, closes: closes)

    web.navigationDelegate = navigation
    web.uiDelegate = windows
    web.allowsBackForwardNavigationGestures = true
    web.underPageBackgroundColor = NSColor(Palette.bg)
    #if DEBUG
      web.isInspectable = true
    #endif
    page.attach(web, client: reach.client, linkedHosts: reach.linkedHosts)

    self.page = page
    self.navigation = navigation
    self.windows = windows
    self.web = web
    ownsConfiguration = opened == nil
  }

  var address: URL? { page.address }

  var awaitsAddress: Bool { address == nil && ownsConfiguration }

  var label: String {
    if let title = page.title, !title.isEmpty { return title }

    return address?.host(percentEncoded: false) ?? "New tab"
  }

  func open(_ url: URL) { page.open(url) }

  func close() {
    web.stopLoading()
    if ownsConfiguration { navigation.release(web) }
    web.removeFromSuperview()
  }

  func loadIcon() async {
    guard let address, address != iconPage, !page.loading else { return }

    iconPage = address

    let read = try? await web.callAsyncJavaScript(Self.iconScript, contentWorld: BrowserWorld.picker) as? String
    let data = read.flatMap { $0.split(separator: ",", maxSplits: 1).last }.flatMap { Data(base64Encoded: String($0)) }

    favicon = data.flatMap(NSImage.init(data:))
  }

  private static let iconScript = """
    const links = [...document.querySelectorAll('link[rel~="icon"]')];
    const href = links.length ? links[links.length - 1].href : new URL('/favicon.ico', location.href).href;
    const reply = await fetch(href).catch(() => null);
    if (!reply || !reply.ok) return null;
    const blob = await reply.blob();
    if (!blob.type.startsWith('image/') || blob.size > 262144) return null;
    return await new Promise((resolve) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.onerror = () => resolve(null);
      reader.readAsDataURL(blob);
    });
    """
}

// oxlint-disable-next-line visor/comments -- WKContentWorld isolates Visor's scripts from the page's
/// The script world Visor's own code runs in on a page, apart from the page's scripts, which can't reach into it.
enum BrowserWorld {
  static let picker = WKContentWorld.world(name: "visor-browser-pane")
}

struct BrowserTabView: NSViewRepresentable {
  let tab: BrowserTab

  func makeNSView(context: Context) -> NSView {
    let box = NSView()

    place(in: box)

    return box
  }

  func updateNSView(_ box: NSView, context: Context) {
    if tab.web.superview !== box { place(in: box) }
  }

  private func place(in box: NSView) {
    for view in box.subviews { view.removeFromSuperview() }
    tab.web.removeFromSuperview()
    tab.web.frame = box.bounds
    tab.web.autoresizingMask = [.width, .height]
    box.addSubview(tab.web)
  }
}
