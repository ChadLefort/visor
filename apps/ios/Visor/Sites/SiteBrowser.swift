import Observation
import UIKit
import VisorKit
import WebKit

/// How a site lays out: its own phone layout, or its desktop one in a laptop-sized window scaled to
/// fit, as `SiteFrame` lays it out.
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
  /// The site it opened on; none for a blank page New opened from the list, until one opens there.
  private(set) var site: Site?
  let start: URL?
  var layout: SiteLayout {
    didSet {
      guard layout != oldValue else { return }

      reload()
    }
  }
  private(set) var title: String?
  /// The page showing, as Copy address and Open in Safari give it; none on a blank page.
  private(set) var address: URL?
  private(set) var canGoBack = false
  private(set) var canGoForward = false
  private(set) var loading = false
  /// How far the page has loaded, from 0 to 1, for the line under the bar.
  private(set) var progress = 0.0
  var problem: String?
  /// The latest certificate answer for this page, for a debug build to show beside a problem.
  var trust: String?
  /// Whether the problem may be iOS keeping Visor off the local network, which Settings can fix.
  var localNetwork = false
  /// Whether the site's last page was its mirror turning away a device not signed in there.
  @ObservationIgnored var refused = false
  /// Set while the screen shows its start, an address to type above the sites to open, as New does.
  var starting = false
  /// The address being typed, from the title or New, until it opens or is cancelled.
  var typing: String?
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
  /// Where Visor mirrors its sites' servers, as its site list last said, for the page's calls.
  @ObservationIgnored private var origins: [String: String] = [:]

  init(site: Site?, start: URL?, layout: SiteLayout) {
    self.site = site
    self.start = start
    self.layout = layout
    address = start
    // A blank page starts as New does: the sites to open, and the address field up.
    starting = start == nil
    typing = start == nil ? "" : nil
  }

  /// A blank page, before anything opened on it.
  var blank: Bool { site == nil }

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
      web.observe(\.estimatedProgress) { [weak self] web, _ in
        MainActor.assumeIsolated { self?.progress = web.estimatedProgress }
      },
    ]
    lay(web)

    if start != nil { open() }
  }

  /// Opens `target`, the site's first page unless it says another, at the address Visor lists for
  /// it now when it's one of Visor's sites. A mirrored site's address carries a ticket that signs this
  /// web view in there, good once and only for a minute, so an older one would be turned away.
  func open(_ target: URL? = nil) {
    guard let page = target ?? start else { return }

    problem = nil
    localNetwork = false
    notice = nil
    starting = false
    typing = nil
    opening?.cancel()
    opening = Task { [weak self, site, client] in
      let list = try? await client?.siteList()
      let sites = list?.sites ?? []
      let own = sites.first { $0.id == site?.id }?.address.map { $0.page(of: page) }
      let listed = Site.listed(page, in: sites)
      let address = listed?.address ?? (target == nil ? own : nil)

      guard !Task.isCancelled else { return }

      let destination = address ?? page

      if SiteLoadFailure.isLocal(destination.host() ?? "") { Self.askForLocalNetwork() }

      guard let self, let web = self.web else { return }

      // A blank page becomes the site it opened.
      if self.site == nil { self.site = listed?.site ?? Site.typed(page.absoluteString) }

      origins = list?.origins ?? origins
      lay(web)
      web.load(URLRequest(url: destination))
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

    scripts.addUserScript(SiteOrigins.script(origins))

    #if DEBUG
      scripts.addUserScript(SiteLayout.pageErrors)
    #endif
  }
}
