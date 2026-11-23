import Observation
import UIKit
import VisorKit
import WebKit

/// How a site lays out: its own phone layout, or its desktop one at desktop width, scaled to fit.
enum SiteLayout: String, CaseIterable, Hashable {
  case phone, desktop

  var title: String {
    switch self {
    case .phone: "Phone"
    case .desktop: "Desktop"
    }
  }

  var contentMode: WKWebpagePreferences.ContentMode {
    switch self {
    case .phone: .mobile
    case .desktop: .desktop
    }
  }

  /// WebKit's desktop mode on an iPhone only changes the user agent, so a page asking for the device's
  /// width would still lay out narrow. This holds its viewport at a desktop width instead.
  static let desktopViewport = WKUserScript(
    source: """
      (() => {
        const content = 'width=1280';
        const fit = () => {
          const metas = document.querySelectorAll('meta[name="viewport"]');
          if (metas.length === 0 && document.head) {
            const meta = document.createElement('meta');
            meta.name = 'viewport';
            meta.content = content;
            document.head.append(meta);
          }
          metas.forEach((meta) => { if (meta.content !== content) meta.content = content; });
        };
        new MutationObserver(fit).observe(document, { childList: true, subtree: true, attributes: true, attributeFilter: ['content'] });
      })();
      """, injectionTime: .atDocumentStart, forMainFrameOnly: true)
}

/// A site open in the app's web view: where it is, what it can go back and forward to, how it lays
/// out, and why it didn't load.
@Observable
final class SiteBrowser {
  let site: Site
  let start: URL
  var layout: SiteLayout {
    didSet {
      guard layout != oldValue, let web else { return }

      lay(web)
      reload()
    }
  }
  private(set) var title: String?
  /// The page showing, as Copy address and Open in Safari give it.
  private(set) var address: URL
  private(set) var canGoBack = false
  private(set) var canGoForward = false
  private(set) var loading = false
  var problem: String?
  @ObservationIgnored private weak var web: WKWebView?
  @ObservationIgnored private var watching: [NSKeyValueObservation] = []

  init(site: Site, start: URL, layout: SiteLayout) {
    self.site = site
    self.start = start
    self.layout = layout
    address = start
  }

  /// Shows the first page, signed in to Visor when Visor serves it, as its mirrored dev servers need.
  func attach(_ web: WKWebView, client: VisorClient) {
    self.web = web
    watching = [
      web.observe(\.title) { [weak self] web, _ in MainActor.assumeIsolated { self?.title = web.title } },
      web.observe(\.url) { [weak self] web, _ in
        MainActor.assumeIsolated { if let url = web.url { self?.address = url } }
      },
      web.observe(\.canGoBack) { [weak self] web, _ in MainActor.assumeIsolated { self?.canGoBack = web.canGoBack } },
      web.observe(\.canGoForward) { [weak self] web, _ in
        MainActor.assumeIsolated { self?.canGoForward = web.canGoForward }
      },
      web.observe(\.isLoading) { [weak self] web, _ in MainActor.assumeIsolated { self?.loading = web.isLoading } },
    ]
    lay(web)

    let request = URLRequest(url: start)

    // Only Visor's own host gets its session: a typed address is someone else's site.
    guard start.host() == client.server.origin.host(), let cookie = client.webCookie(for: start) else {
      web.load(request)

      return
    }

    web.configuration.websiteDataStore.httpCookieStore.setCookie(cookie) { web.load(request) }
  }

  func back() { web?.goBack() }

  func forward() { web?.goForward() }

  /// Loads the page again, or the first page when it never loaded.
  func reload() {
    guard let web else { return }

    problem = nil

    if web.url == nil { web.load(URLRequest(url: start)) } else { web.reload() }
  }

  private func lay(_ web: WKWebView) {
    let scripts = web.configuration.userContentController

    scripts.removeAllUserScripts()

    if layout == .desktop { scripts.addUserScript(SiteLayout.desktopViewport) }
  }
}
