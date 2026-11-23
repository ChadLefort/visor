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

  #if DEBUG
    /// The page's uncaught errors, for the banner over it, since a site that fails in its scripts
    /// shows nothing at all.
    static let pageErrors = WKUserScript(
      source: """
        (() => {
          const post = (text) => window.webkit.messageHandlers.\(SiteBrowser.errorHandler).postMessage(String(text));
          window.addEventListener('error', (event) => post(event.message + (event.filename ? ' (' + event.filename + ':' + event.lineno + ')' : '')));
          window.addEventListener('unhandledrejection', (event) => post(event.reason));
        })();
        """, injectionTime: .atDocumentStart, forMainFrameOnly: true)
  #endif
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
  /// The latest certificate answer for this page, for a debug build to show beside a problem.
  var trust: String?
  /// Whether the problem may be iOS keeping Visor off the local network, which Settings can fix.
  var localNetwork = false
  /// Whether the site's last page was its mirror turning away a device not signed in there.
  @ObservationIgnored var refused = false
  /// Set while the screen shows its start, an address to type above the sites to open, as New does.
  var starting = false
  /// What's wrong with the page showing: the error status it came with, or in debug builds its latest
  /// uncaught script error, either of which can leave it blank.
  var notice: String?
  #if DEBUG
    static let errorHandler = "visorSiteError"
  #endif
  @ObservationIgnored private weak var web: WKWebView?
  @ObservationIgnored private var client: VisorClient?
  @ObservationIgnored private var opening: Task<Void, Never>?
  @ObservationIgnored private var watching: [NSKeyValueObservation] = []

  init(site: Site, start: URL, layout: SiteLayout) {
    self.site = site
    self.start = start
    self.layout = layout
    address = start
  }

  /// Shows the first page.
  func attach(_ web: WKWebView, client: VisorClient) {
    self.web = web
    self.client = client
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
    open()
  }

  /// Opens `target`, the site's first page unless it says another, at the address Visor lists for
  /// it now when it's one of Visor's sites. A mirrored site's address carries a ticket that signs this
  /// web view in there, good once and only for a minute, so an older one would be turned away.
  func open(_ target: URL? = nil) {
    let page = target ?? start

    problem = nil
    localNetwork = false
    notice = nil
    starting = false
    opening?.cancel()
    opening = Task { [weak self, site, client] in
      let sites = (try? await client?.sites()) ?? []
      let own = sites.first { $0.id == site.id }?.address.map { $0.page(of: page) }
      let address = Site.listed(page, in: sites)?.address ?? (target == nil ? own : nil)

      guard !Task.isCancelled else { return }

      let destination = address ?? page

      if SiteLoadFailure.isLocal(destination.host() ?? "") { Self.askForLocalNetwork() }

      self?.web?.load(URLRequest(url: destination))
    }
  }

  @ObservationIgnored private static let nearby = NearbyBrowser()
  @ObservationIgnored private static var askedForLocalNetwork = false

  /// iOS asks for Local Network the first time the app itself looks on the network, which reaching
  /// Visor through another address may never have done. A web view's loads alone may not ask. Once
  /// a launch, beside the load, which never waits for it.
  private static func askForLocalNetwork() {
    guard !askedForLocalNetwork else { return }

    askedForLocalNetwork = true
    nearby.start()
    Task {
      try? await Task.sleep(for: .seconds(5))
      nearby.stop()
    }
  }

  /// Opens an address the owner typed, as `Site.typed` reads it; false when it isn't one.
  func go(_ text: String) -> Bool {
    guard let address = Site.typed(text)?.address else { return false }

    open(address)

    return true
  }

  /// Shows why the page didn't load, over it.
  func fail(_ failure: SiteLoadFailure) {
    problem = failure.message
    localNetwork = failure.localNetwork
  }

  func back() { web?.goBack() }

  func forward() { web?.goForward() }

  /// Loads the page again, or opens the site afresh when it never loaded or the site turned this
  /// web view away.
  func reload() {
    guard let web else { return }

    problem = nil
    localNetwork = false
    notice = nil

    if web.url == nil || refused { open(web.url) } else { web.reload() }
  }

  private func lay(_ web: WKWebView) {
    let scripts = web.configuration.userContentController

    scripts.removeAllUserScripts()

    if layout == .desktop { scripts.addUserScript(SiteLayout.desktopViewport) }

    #if DEBUG
      scripts.addUserScript(SiteLayout.pageErrors)
    #endif
  }
}
