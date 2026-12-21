import CoreGraphics
import Foundation
import Observation
import VisorKit
import WebKit

enum SiteLayout: String, CaseIterable, Hashable {
  case phone, desktop

  var title: String {
    switch self {
    case .phone: "Phone"
    case .desktop: "Desktop"
    }
  }

  var symbol: String {
    switch self {
    case .phone: "iphone"
    case .desktop: "desktopcomputer"
    }
  }

  static var remembered: SiteLayout {
    get { UserDefaults.standard.string(forKey: SiteSettings.layout).flatMap(SiteLayout.init) ?? .phone }
    set { UserDefaults.standard.set(newValue.rawValue, forKey: SiteSettings.layout) }
  }

  var contentMode: WKWebpagePreferences.ContentMode {
    switch self {
    case .phone: .mobile
    case .desktop: .desktop
    }
  }

  #if DEBUG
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

enum DesktopScreen: String, CaseIterable, Hashable {
  case laptop = "1280x800"
  case standard = "1440x900"
  case large = "1920x1080"

  var size: CGSize {
    switch self {
    case .laptop: CGSize(width: 1280, height: 800)
    case .standard: CGSize(width: 1440, height: 900)
    case .large: CGSize(width: 1920, height: 1080)
    }
  }

  var title: String { "\(Int(size.width)) × \(Int(size.height))" }
}

@Observable
final class SiteBrowser {
  private(set) var site: Site?
  let start: URL?
  var layout: SiteLayout {
    didSet {
      guard layout != oldValue else { return }

      reload()
    }
  }
  private(set) var title: String?
  private(set) var address: URL?
  // oxlint-disable-next-line visor/comments -- Observation tracks reads inside computed getters
  // Stored so the toolbar menu doesn't subscribe to address redirects during a load.
  private(set) var hasPage = false
  private(set) var canGoBack = false
  private(set) var canGoForward = false
  private(set) var loading = false
  private(set) var progress = 0.0
  var problem: String?
  var trust: String?
  var localNetwork = false
  @ObservationIgnored var refused = false
  var starting = false
  var typing: String?
  var notice: String?
  #if DEBUG
    static let errorHandler = "visorSiteError"
  #endif
  @ObservationIgnored private weak var web: WKWebView?
  @ObservationIgnored private var client: VisorClient?
  @ObservationIgnored private var opening: Task<Void, Never>?
  @ObservationIgnored private var watching: [NSKeyValueObservation] = []
  @ObservationIgnored private var origins: [String: String] = [:]
  /// Where the Visor CA may vouch for a certificate here: this Visor, its linked instances and the
  /// sites it mirrors. Any other site gets only what iOS trusts.
  @ObservationIgnored private(set) var anchoredHosts: Set<String> = []

  init(site: Site?, start: URL?, layout: SiteLayout) {
    self.site = site
    self.start = start
    self.layout = layout
    address = start
    hasPage = site != nil && start != nil
    starting = start == nil
    typing = start == nil ? "" : nil
  }

  var blank: Bool { site == nil }

  func attach(_ web: WKWebView, client: VisorClient, linkedHosts: Set<String>) {
    self.web = web
    self.client = client
    anchoredHosts = linkedHosts.union([client.server.origin.host()?.lowercased()].compactMap(\.self))
    // oxlint-disable-next-line visor/comments -- Observation notifies on equal writes and WebKit re-fires KVO
    // Guard unchanged KVO fires so an open toolbar menu doesn't rebuild mid-load.
    watching = [
      web.observe(\.title) { [weak self] web, _ in
        MainActor.assumeIsolated { if let self, self.title != web.title { self.title = web.title } }
      },
      web.observe(\.url) { [weak self] web, _ in
        MainActor.assumeIsolated {
          guard let self, let url = web.url, self.address != url else { return }

          self.address = url
          self.updateHasPage()
        }
      },
      web.observe(\.canGoBack) { [weak self] web, _ in
        MainActor.assumeIsolated { if let self, self.canGoBack != web.canGoBack { self.canGoBack = web.canGoBack } }
      },
      web.observe(\.canGoForward) { [weak self] web, _ in
        MainActor.assumeIsolated {
          if let self, self.canGoForward != web.canGoForward { self.canGoForward = web.canGoForward }
        }
      },
      web.observe(\.isLoading) { [weak self] web, _ in
        MainActor.assumeIsolated { if let self, self.loading != web.isLoading { self.loading = web.isLoading } }
      },
      web.observe(\.estimatedProgress) { [weak self] web, _ in
        MainActor.assumeIsolated {
          if let self, self.progress != web.estimatedProgress { self.progress = web.estimatedProgress }
        }
      },
    ]
    lay(web)

    if start != nil { open() }
  }

  /// A mirrored site's address carries a ticket that signs this web view in, good once and for a minute,
  /// so the address is read fresh from the site list.
  func open(_ target: URL? = nil) {
    guard let page = target ?? start else { return }

    problem = nil
    localNetwork = false
    notice = nil
    starting = false
    typing = nil
    opening?.cancel()
    opening = Task { [weak self, site, client] in
      let list: SiteList? = if let client { try? await SitesService.list.run(on: client) } else { nil }
      let sites = list?.sites ?? []
      let own = sites.first { $0.id == site?.id }?.address.map { $0.page(of: page) }
      let listed = Site.listed(page, in: sites)
      let address = listed?.address ?? (target == nil ? own : nil)

      guard !Task.isCancelled else { return }

      let destination = address ?? page

      if SiteLoadFailure.isLocal(destination.host() ?? "") { Self.askForLocalNetwork() }

      guard let self, let web = self.web else { return }

      if self.site == nil {
        self.site = listed?.site ?? Site.typed(page.absoluteString)
        updateHasPage()
      }

      origins = list?.origins ?? origins
      anchoredHosts.formUnion(list?.mirrorHosts ?? [])
      lay(web)
      web.load(URLRequest(url: destination))
    }
  }

  @ObservationIgnored private static let nearby = NearbyBrowser()
  @ObservationIgnored private static var askedForLocalNetwork = false

  /// iOS asks for Local Network only when the app itself looks on the network, which a web view's loads may not trigger.
  private static func askForLocalNetwork() {
    guard !askedForLocalNetwork else { return }

    askedForLocalNetwork = true
    nearby.start()
    Task {
      try? await Task.sleep(for: .seconds(5))
      nearby.stop()
    }
  }

  func go(_ text: String) -> Bool {
    guard let address = Site.typed(text)?.address else { return false }

    open(address)

    return true
  }

  func fail(_ failure: SiteLoadFailure) {
    problem = failure.message
    localNetwork = failure.localNetwork
  }

  func back() { web?.goBack() }

  func forward() { web?.goForward() }

  func reload() {
    guard let web else { return }

    problem = nil
    localNetwork = false
    notice = nil

    if web.url == nil || refused { open(web.url) } else { web.reload() }
  }

  private func updateHasPage() {
    let ready = site != nil && address != nil

    if hasPage != ready { hasPage = ready }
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
