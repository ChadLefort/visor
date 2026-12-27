import AppKit
import SwiftUI
import VisorKit
import os

@Observable
final class BrowserTab: Identifiable {
  let id = UUID()
  let serverTabID: String?
  private(set) var address: URL?
  private(set) var title: String?
  private(set) var loading = false
  private(set) var progress: Double = 0
  private(set) var canGoBack = false
  private(set) var canGoForward = false
  private(set) var problem: PageProblem?
  var notice: String?
  private(set) var favicon: NSImage?
  private(set) var tools: BrowserTools?
  private(set) var browserReady = false
  private(set) var painted = false
  private(set) var context: BrowserContext?

  let downloads = BrowserDownloads()
  let media = BrowserMedia()
  @ObservationIgnored let start = BrowserStart()
  @ObservationIgnored let keys: BrowserPageKeys
  @ObservationIgnored let hosts: BrowserPageHosts
  @ObservationIgnored private var cefHandle: UnsafeMutableRawPointer?
  @ObservationIgnored private var devTools: CEFDevToolsClient?
  @ObservationIgnored private var selfBox: Unmanaged<BrowserTab>?
  @ObservationIgnored private let onPopup: (URL) -> BrowserTab?
  @ObservationIgnored private let onInspect: (CGPoint) -> Void
  @ObservationIgnored private let onClose: (UUID) -> Void
  @ObservationIgnored private var created = false
  @ObservationIgnored private var closed = false
  private(set) var iconURL: String?
  @ObservationIgnored private let ownsAddress: Bool
  @ObservationIgnored private let conversation: String?
  @ObservationIgnored private let isGeneral: Bool
  @ObservationIgnored private var asleep: Bool
  @ObservationIgnored private var landed = false
  @ObservationIgnored private var replacement: (@MainActor () -> Void)?

  var isPrivate: Bool { context != nil }

  init(
    url: URL?, conversation: String?, isGeneral: Bool, serverTabID: String? = nil, asleep: Bool = false,
    opensPopup: @escaping (URL) -> BrowserTab?, inspects: @escaping (CGPoint) -> Void, closes: @escaping (UUID) -> Void
  ) {
    let keys = BrowserPageKeys()

    self.keys = keys
    hosts = BrowserPageHosts(keys: keys)
    self.serverTabID = serverTabID
    self.conversation = conversation
    self.isGeneral = isGeneral
    self.asleep = asleep
    address = url
    onPopup = opensPopup
    onInspect = inspects
    onClose = closes
    ownsAddress = url == nil && serverTabID == nil
    hosts.draws = { [weak self] in try? await self?.drawn() }

    if asleep { recall() } else { startCEF() }
  }

  func wake() {
    guard asleep else { return }

    asleep = false
    startCEF()
  }

  private func recall() {
    guard let visit = BrowserHistory.visits().first(where: { $0.url == address?.absoluteString }) else { return }

    title = visit.title.isEmpty ? nil : visit.title

    guard let icon = visit.icon else { return }

    Task {
      let image = await PageIcons.load(icon, nil)

      if favicon == nil { favicon = image }
    }
  }

  var drawing: Bool { address != nil && problem == nil && !painted }

  var awaitsAddress: Bool { address == nil && ownsAddress }

  var label: String {
    if let title, !title.isEmpty, !Self.isMarkerTitle(title) { return title }

    return address?.host(percentEncoded: false) ?? "New tab"
  }

  var page: Favorite? {
    address.map { Favorite(url: $0.absoluteString, title: title ?? "", icon: iconURL) }
  }

  var markerTitle: String? { serverTabID.map { "visor:\($0)" } }

  var relayTargetID: String { id.uuidString.lowercased() }

  var relayTarget: BrowserRelayTarget? {
    guard browserReady, let cefHandle else { return nil }

    let liveURL = CEFRuntime.shared.currentURL(cefHandle)
    let isMarker =
      liveURL == nil || liveURL?.isEmpty == true || liveURL == "about:blank"
      || liveURL?.hasPrefix("data:text/html,<title>visor:") == true

    if isMarker {
      return BrowserRelayTarget(id: relayTargetID, title: markerTitle ?? "", url: "about:blank")
    }

    return BrowserRelayTarget(
      id: relayTargetID, title: title ?? "", url: liveURL ?? address?.absoluteString ?? "about:blank",
      faviconUrl: iconURL)
  }

  func open(_ url: URL) {
    notice = nil
    address = url
    if cefHandle != nil {
      replacePage { CEFRuntime.shared.navigate($0.cefHandle, to: url.absoluteString) }
    } else if !CEFRuntime.shared.isBundled {
      problem = .unopened("Chromium Embedded Framework isn't bundled in this build.")
    }
  }

  func back() { CEFRuntime.shared.goBack(cefHandle) }
  func forward() { CEFRuntime.shared.goForward(cefHandle) }
  func reload() {
    replacePage { CEFRuntime.shared.reload($0.cefHandle) }
  }

  func waitForPage() {
    problem = nil
    CEFRuntime.shared.waitForPage(cefHandle)
  }

  private func replacePage(_ load: @escaping (BrowserTab) -> Void) {
    switch problem {
    case .hung:
      // oxlint-disable-next-line visor/comments -- Chromium drops a load asked for while the page's process is ending
      // A hung page has to end first, and Chromium drops what is loaded before it has. When only a frame inside the
      // page hung, the page itself never ends, so the load is asked for now as well.
      replacement = { [weak self] in self.map(load) }
      CEFRuntime.shared.endPage(cefHandle)
      problem = nil
    case .ended: break
    case .unopened, nil: problem = nil
    }

    load(self)
  }

  func inspect(at element: CGPoint? = nil) {
    if tools == nil, let page = try? ensureDevTools() {
      tools = BrowserTools(for: page, in: context) { [onPopup] in _ = onPopup($0) }
    }

    if let element { tools?.inspect(element) }
  }

  func followKeys(_ vim: Bool) async {
    guard vim else { return keys.stop() }

    if let page = try? ensureDevTools() { await keys.start(page) }
  }

  func stopInspecting() {
    tools?.close()
    tools = nil
  }

  func close() {
    stopInspecting()
    keys.stop()
    browserReady = false
    BrowserTabRegistry.shared.unregister(relayTargetID)
    devTools?.invalidate()
    devTools = nil
    hosts.page.removeFromSuperview()
    closed = true

    if created || cefHandle == nil { end() }
  }

  // oxlint-disable-next-line visor/comments -- Chromium keeps an unretained pointer to the view it is making a browser in
  /// A tab closed before Chromium made its browser ends once it has, as it still draws into the tab's view until then.
  private func end() {
    if let cefHandle {
      CEFRuntime.shared.closeBrowser(cefHandle)
      downloads.close()
      media.close()
      CEFRuntime.shared.destroyTab(cefHandle)
      self.cefHandle = nil
    }

    selfBox?.release()
    selfBox = nil
  }

  func ensureDevTools() throws -> CEFDevToolsClient {
    if let devTools { return devTools }

    guard browserReady, let cefHandle, let created = CEFDevToolsClient(tabHandle: cefHandle) else {
      throw CDPError.unavailable
    }

    devTools = created
    return created
  }

  private func drawn() async throws {
    if address != nil, problem == nil { try await ensureDevTools().drawn() }
  }

  private func uncover() async {
    do {
      try await drawn()
      painted = true
    } catch {
      Log.browser.info("A page left before it was drawn: \(error.localizedDescription)")
    }
  }

  func holdDialogs(_ held: Bool) { CEFRuntime.shared.holdDialogs(cefHandle, held) }

  func answerDialog(accepted: Bool) -> Bool { CEFRuntime.shared.answerDialog(cefHandle, accepted: accepted) }

  func removeDevToolsListener(_ token: UUID) {
    devTools?.removeListener(token)
  }

  private func handleCreated() {
    created = true

    if closed { return end() }

    browserReady = true
    BrowserTabRegistry.shared.register(self)

    Task {
      if let page = try? ensureDevTools() { await ExtensionBridge.shared.prepare(page) }

      if let address, Self.isExtensionPage(address) {
        CEFRuntime.shared.navigate(cefHandle, to: address.absoluteString)
      }
    }
  }

  private static func isExtensionPage(_ address: URL) -> Bool { address.scheme == "chrome-extension" }

  private func startCEF() {
    guard CEFRuntime.shared.ensureStarted() else {
      if address != nil { problem = .unopened("Chromium Embedded Framework isn't bundled in this build.") }
      return
    }

    let initial: String
    if let address, !Self.isExtensionPage(address) {
      initial = address.absoluteString
    } else if let marker = markerTitle {
      initial = "data:text/html,<title>\(marker)</title>"
    } else {
      initial = "about:blank"
    }

    let box = Unmanaged.passRetained(self)
    selfBox = box
    context = CEFRuntime.shared.requestContext(for: conversation, isGeneral: isGeneral)
    media.memory = context?.media ?? .shared
    var callbacks = Self.makeCallbacks()
    callbacks.hearMedia()

    cefHandle = CEFRuntime.shared.createBrowser(
      in: hosts.page, url: initial, context: context?.pointer, callbacks: callbacks, userData: box.toOpaque())

    downloads.page = cefHandle
    media.page = cefHandle

    if cefHandle == nil {
      selfBox?.release()
      selfBox = nil
      problem = .unopened("Couldn't start the Chromium browser view.")
    }
  }

  private func handleAddress(_ raw: String) {
    if raw.isEmpty || raw == "about:blank" || raw.hasPrefix("data:text/html,<title>visor:") {
      // oxlint-disable-next-line visor/comments -- Chromium reports a new tab's blank page late
      // Chromium also reports the blank page a new tab starts on, which can come after the tab was given an address.
      if landed {
        landed = false
        address = nil
        title = nil
        favicon = nil
        iconURL = nil
        problem = nil
      }

      return
    }

    if let parsed = URL(string: raw) {
      landed = true
      address = parsed
      problem = nil
      replacement = nil

      if !painted { Task { await uncover() } }
    }
  }

  private func handleTitle(_ raw: String) {
    if Self.isMarkerTitle(raw) { return }

    // Chromium titles an untitled page with its address, where WebKit left the title empty.
    let untitled = raw.isEmpty || raw == "about:blank" || raw == address?.absoluteString
    title = untitled ? nil : raw
  }

  private func handleLoadingState(isLoading: Bool, canGoBack: Bool, canGoForward: Bool) {
    loading = isLoading
    self.canGoBack = canGoBack
    self.canGoForward = canGoForward

    if !isLoading {
      progress = 1

      if landed, !painted { Task { await uncover() } }
    }
  }

  private func handleProgress(_ value: Double) {
    progress = value
  }

  private func handleLoadError(code: Int32, text: String, failedURL: String) {
    if failedURL.hasPrefix("data:text/html,<title>visor:") { return }

    problem = .unopened(text.isEmpty ? "Error \(code)" : text)
  }

  private func handleEnded(_ end: PageEnd) {
    if let replacement {
      self.replacement = nil
      DispatchQueue.main.async(execute: replacement)
    } else {
      problem = .ended(end)
    }
  }

  private func handleFaviconURL(_ raw: String) {
    guard raw != iconURL, ["http", "https"].contains(URL(string: raw)?.scheme?.lowercased()) else { return }

    iconURL = raw
    CEFRuntime.shared.downloadIcon(cefHandle, from: raw)
  }

  private func handlePopup(_ raw: String) {
    guard let url = URL(string: raw) else { return }

    if let opened = onPopup(url) { downloads.handClick(to: opened.downloads) }
  }

  private func handleDownload(_ id: UInt32, suggested: String) {
    downloads.start(
      id, suggested: suggested, site: address?.host(percentEncoded: false) ?? "This page",
      byAgent: serverTabID != nil || BrowserRelayLink.shared.drives(self))
  }

  private static func isMarkerTitle(_ text: String) -> Bool {
    text.hasPrefix("visor:")
  }

  static func tab(from pointer: UnsafeMutableRawPointer?) -> BrowserTab? {
    guard let pointer else { return nil }

    return Unmanaged<BrowserTab>.fromOpaque(pointer).takeUnretainedValue()
  }

  private static func makeCallbacks() -> VisorCEFCallbacks {
    VisorCEFCallbacks(
      onCreated: { user, _ in
        guard let tab = BrowserTab.tab(from: user) else { return }

        tab.handleCreated()
      },
      onAddressChange: { user, cUrl in
        guard let tab = BrowserTab.tab(from: user), let cUrl else { return }

        tab.handleAddress(String(cString: cUrl))
      },
      onTitleChange: { user, cTitle in
        guard let tab = BrowserTab.tab(from: user), let cTitle else { return }

        tab.handleTitle(String(cString: cTitle))
      },
      onLoadingStateChange: { user, isLoading, canGoBack, canGoForward in
        guard let tab = BrowserTab.tab(from: user) else { return }

        tab.handleLoadingState(isLoading: isLoading, canGoBack: canGoBack, canGoForward: canGoForward)
      },
      onLoadingProgressChange: { user, progress in
        guard let tab = BrowserTab.tab(from: user) else { return }

        tab.handleProgress(progress)
      },
      onLoadError: { user, code, cErr, cUrl in
        guard let tab = BrowserTab.tab(from: user) else { return }

        let err = cErr.map { String(cString: $0) } ?? ""
        let url = cUrl.map { String(cString: $0) } ?? ""
        tab.handleLoadError(code: code, text: err, failedURL: url)
      },
      onFaviconURLChange: { user, cIcon in
        guard let tab = BrowserTab.tab(from: user), let cIcon else { return }

        tab.handleFaviconURL(String(cString: cIcon))
      },
      onFavicon: { user, cIcon, png, length in
        guard let tab = BrowserTab.tab(from: user), let cIcon, let png, String(cString: cIcon) == tab.iconURL else {
          return
        }

        tab.favicon = NSImage(data: Data(bytes: png, count: length))
      },
      onBeforePopup: { user, cUrl in
        guard let tab = BrowserTab.tab(from: user), let cUrl else { return }

        tab.handlePopup(String(cString: cUrl))
      },
      onBeforeClose: { user in
        guard let tab = BrowserTab.tab(from: user) else { return }

        tab.stopInspecting()
        tab.browserReady = false
        BrowserTabRegistry.shared.unregister(tab.relayTargetID)
        tab.devTools?.invalidate()
        tab.devTools = nil
        tab.onClose(tab.id)
      },
      onInspect: { user, x, y in
        BrowserTab.tab(from: user)?.onInspect(CGPoint(x: Int(x), y: Int(y)))
      },
      onPageEnded: { user, status in
        BrowserTab.tab(from: user)?.handleEnded(PageEnd(status: status))
      },
      onPageHung: { user in
        BrowserTab.tab(from: user)?.problem = .hung
      },
      onPageRecovered: { user in
        guard let tab = BrowserTab.tab(from: user), tab.problem == .hung else { return }

        tab.problem = nil
      },
      onDownload: { user, id, cName in
        guard let tab = BrowserTab.tab(from: user) else { return }

        tab.handleDownload(id, suggested: cName.map { String(cString: $0) } ?? "")
      },
      onDownloadChanged: { user, id, state, received, total, reason in
        guard let tab = BrowserTab.tab(from: user), let state = CEFDownloadState(rawValue: state) else { return }

        tab.downloads.changed(id, state, received: received, total: total, reason: reason)
      }
    )
  }
}
