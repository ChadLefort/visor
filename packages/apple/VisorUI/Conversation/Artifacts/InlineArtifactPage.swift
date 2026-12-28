import SwiftUI
import VisorKit
import WebKit

@Observable
final class InlineArtifactPage {
  let url: URL
  private(set) var height = CGFloat(InlineArtifactRules.shared.startHeight)
  private(set) var wide = false
  private(set) var load = PageLoad()
  @ObservationIgnored weak var host: InlineArtifactHost?
  @ObservationIgnored private var delegate: ArtifactPageDelegate?
  @ObservationIgnored private var web: WKWebView?
  @ObservationIgnored private var reported: (height: Double, wide: Bool)?
  @ObservationIgnored private var settling: Task<Void, Never>?
  @ObservationIgnored private var clicked: (link: String, until: ContinuousClock.Instant)?

  init(url: URL) { self.url = url }

  private static var tallest: CGFloat { CGFloat(InlineArtifactRules.shared.maxHeight) }

  var shownHeight: CGFloat { min(height, Self.tallest) }
  var tall: Bool { height > Self.tallest }
  var cut: Bool { tall || wide }
  var isOpen: Bool { web != nil }
  var onScreen: Bool { web?.isSeen == true }

  func webView(for client: VisorClient) -> WKWebView {
    if let web { return web }

    let delegate = ArtifactPageDelegate(url: url, client: client, load: load)

    delegate.inline = self

    let made = delegate.makeWebView { configuration in
      configuration.preferences.javaScriptCanOpenWindowsAutomatically = false
      configuration.mediaTypesRequiringUserActionForPlayback = .all
      InlineArtifactReports(page: self).listen(in: configuration.userContentController)

      return InlineWebView(frame: .zero, configuration: configuration)
    }

    self.delegate = delegate
    web = made

    return made
  }

  func use(_ client: VisorClient) { delegate?.client = client }

  func close() {
    drop()
    load = PageLoad()
  }

  func drop() {
    web?.stopLoading()
    web?.removeFromSuperview()
    delegate = nil
    web = nil
    clicked = nil
    reported = nil
    settling?.cancel()
    settling = nil
  }

  func closesUnseen() -> Bool {
    guard isOpen, !onScreen else { return false }

    close()

    return true
  }

  func fit(_ next: Double, wide: Bool) {
    guard next > 0, delegate?.committed == true else { return }

    reported = (next, wide)
    takeReport()
  }

  func takeReport() {
    guard let reported, settling == nil, delegate?.committed == true, onScreen else { return }

    self.reported = nil

    if height != reported.height || wide != reported.wide {
      height = reported.height
      wide = reported.wide
      settle()
    }

    web?.frame.size.height = shownHeight

    if !load.shown { load.shown = true }
  }

  private func settle() {
    settling = Task { [weak self] in
      do { try await Task.sleep(for: .milliseconds(InlineArtifactRules.shared.settleMs)) } catch { return }

      self?.settling = nil
      self?.takeReport()
    }
  }

  func click(_ link: String, for time: Duration) { clicked = (link, .now + time) }

  func opens(_ target: URL) -> Bool {
    guard let clicked, .now < clicked.until, Self.plain(clicked.link) == Self.plain(target.absoluteString) else {
      return false
    }

    self.clicked = nil

    return true
  }

  // oxlint-disable-next-line visor/comments -- the page and WebKit's URL escape different characters of one address
  private static func plain(_ link: String) -> String { link.removingPercentEncoding ?? link }
}

// oxlint-disable-next-line visor/comments -- WebKit gives each open page a process of its own
/// Kept by the transcript rather than the rows, so a page scrolled away and back is as the owner left it. Each open
/// page has a process of its own, so only the last few stay open off screen.
final class InlineArtifactPages {
  private static let most = 4
  private static let all: NSHashTable<InlineArtifactPages> = {
    LowMemory.clears { for pages in InlineArtifactPages.all.allObjects { pages.closeUnseen() } }

    return .weakObjects()
  }()

  private var pages: [URL: InlineArtifactPage] = [:]
  private var open: [InlineArtifactPage] = []

  init() { Self.all.add(self) }

  func page(at url: URL) -> InlineArtifactPage {
    if let known = pages[url] { return known }

    let page = InlineArtifactPage(url: url)

    pages[url] = page

    return page
  }

  func opened(_ page: InlineArtifactPage) {
    open.removeAll { $0 === page || !$0.isOpen }
    open.append(page)

    while open.count > Self.most, let oldest = open.firstIndex(where: { !$0.onScreen && $0 !== page }) {
      open.remove(at: oldest).close()
    }
  }

  func closeUnseen() {
    for page in pages.values { _ = page.closesUnseen() }
  }

  func retryFailed() {
    for page in pages.values where page.load.problem != nil { page.close() }
  }

  func openSeen() {
    for page in pages.values { page.host?.openIfSeen() }
  }
}
