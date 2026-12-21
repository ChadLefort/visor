import AppKit
import SwiftUI
import VisorKit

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
  private(set) var problem: String?
  var notice: String?
  private(set) var favicon: NSImage?

  @ObservationIgnored let containerView: NSView
  @ObservationIgnored private var cefHandle: UnsafeMutableRawPointer?
  @ObservationIgnored private var devTools: CEFDevToolsClient?
  @ObservationIgnored private var browserReady = false
  @ObservationIgnored private var selfBox: Unmanaged<BrowserTab>?
  @ObservationIgnored private let onPopup: (URL) -> Void
  @ObservationIgnored private let onClose: () -> Void
  @ObservationIgnored private var iconURL: String?
  @ObservationIgnored private var iconTask: Task<Void, Never>?
  @ObservationIgnored private let ownsAddress: Bool

  init(
    url: URL?, conversation: String? = nil, isGeneral: Bool = true, serverTabID: String? = nil,
    opensPopup: @escaping (URL) -> Void, closes: @escaping () -> Void
  ) {
    self.serverTabID = serverTabID
    address = url
    onPopup = opensPopup
    onClose = closes
    ownsAddress = url == nil && serverTabID == nil
    containerView = NSView(frame: NSRect(x: 0, y: 0, width: 1024, height: 768))
    containerView.wantsLayer = true

    startCEF(initialURL: url, conversation: conversation, isGeneral: isGeneral)
  }

  deinit {
    iconTask?.cancel()
  }

  var awaitsAddress: Bool { address == nil && ownsAddress }

  var label: String {
    if let title, !title.isEmpty, !Self.isMarkerTitle(title) { return title }

    return address?.host(percentEncoded: false) ?? "New tab"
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
    problem = nil
    notice = nil
    address = url
    if let cefHandle {
      CEFRuntime.shared.navigate(cefHandle, to: url.absoluteString)
    } else if !CEFRuntime.shared.isBundled {
      problem = "Chromium Embedded Framework isn't bundled in this build."
    }
  }

  func back() { CEFRuntime.shared.goBack(cefHandle) }
  func forward() { CEFRuntime.shared.goForward(cefHandle) }
  func reload() {
    problem = nil
    CEFRuntime.shared.reload(cefHandle)
  }
  func stop() { CEFRuntime.shared.stopLoad(cefHandle) }

  func reparent() {
    guard let cefHandle else { return }

    CEFRuntime.shared.reparent(cefHandle, into: containerView)
  }

  func close() {
    iconTask?.cancel()
    iconTask = nil
    browserReady = false
    BrowserTabRegistry.shared.unregister(relayTargetID)
    devTools?.invalidate()
    devTools = nil
    if let cefHandle {
      CEFRuntime.shared.closeBrowser(cefHandle)
      CEFRuntime.shared.destroyTab(cefHandle)
      self.cefHandle = nil
    }
    containerView.removeFromSuperview()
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

  func removeDevToolsListener(_ token: UUID) {
    devTools?.removeListener(token)
  }

  private func handleCreated() {
    browserReady = true
    BrowserTabRegistry.shared.register(self)
  }

  private func startCEF(initialURL: URL?, conversation: String?, isGeneral: Bool) {
    guard CEFRuntime.shared.ensureStarted() else {
      if initialURL != nil { problem = "Chromium Embedded Framework isn't bundled in this build." }
      return
    }

    let initial: String
    if let initialURL {
      initial = initialURL.absoluteString
    } else if let marker = markerTitle {
      initial = "data:text/html,<title>\(marker)</title>"
    } else {
      initial = "about:blank"
    }

    let box = Unmanaged.passRetained(self)
    selfBox = box
    let context = CEFRuntime.shared.requestContext(for: conversation, isGeneral: isGeneral)
    let callbacks = Self.makeCallbacks()

    cefHandle = CEFRuntime.shared.createBrowser(
      in: containerView, url: initial, context: context, callbacks: callbacks, userData: box.toOpaque())

    if cefHandle == nil {
      selfBox?.release()
      selfBox = nil
      problem = "Couldn't start the Chromium browser view."
    }
  }

  private func handleAddress(_ raw: String) {
    if raw.isEmpty || raw == "about:blank" || raw.hasPrefix("data:text/html,<title>visor:") {
      return
    }

    if let parsed = URL(string: raw) {
      address = parsed
      problem = nil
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
    if !isLoading { progress = 1 }
  }

  private func handleProgress(_ value: Double) {
    progress = value
  }

  private func handleLoadError(code: Int32, text: String, failedURL: String) {
    if failedURL.hasPrefix("data:text/html,<title>visor:") { return }

    problem = text.isEmpty ? "Error \(code)" : text
  }

  private func handleFaviconURL(_ raw: String) {
    guard raw != iconURL, let url = URL(string: raw), ["http", "https"].contains(url.scheme?.lowercased()) else {
      return
    }

    iconURL = raw
    iconTask?.cancel()
    iconTask = Task { [weak self] in
      guard
        let (data, response) = try? await URLSession.shared.data(from: url),
        let http = response as? HTTPURLResponse, (200..<300).contains(http.statusCode),
        data.count <= 262_144,
        let image = NSImage(data: data),
        !Task.isCancelled
      else { return }

      self?.favicon = image
    }
  }

  private func handlePopup(_ raw: String) {
    guard let url = URL(string: raw) else { return }

    onPopup(url)
  }

  private static func isMarkerTitle(_ text: String) -> Bool {
    text.hasPrefix("visor:")
  }

  private static func tab(from pointer: UnsafeMutableRawPointer?) -> BrowserTab? {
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
      onBeforePopup: { user, cUrl in
        guard let tab = BrowserTab.tab(from: user), let cUrl else { return }

        tab.handlePopup(String(cString: cUrl))
      },
      onBeforeClose: { user in
        guard let tab = BrowserTab.tab(from: user) else { return }

        tab.browserReady = false
        BrowserTabRegistry.shared.unregister(tab.relayTargetID)
        tab.devTools?.invalidate()
        tab.devTools = nil
        tab.onClose()
      }
    )
  }
}

struct BrowserTabView: NSViewRepresentable {
  let tab: BrowserTab

  func makeNSView(context: Context) -> NSView {
    let box = NSView()

    // SwiftUI's clip shape stops at an AppKit view, so the page's own layers are rounded here.
    box.wantsLayer = true
    box.layer?.cornerRadius = PaneLook.radius
    box.layer?.cornerCurve = .continuous
    box.layer?.masksToBounds = true
    place(in: box)

    return box
  }

  func updateNSView(_ box: NSView, context: Context) {
    if tab.containerView.superview !== box { place(in: box) }
    tab.containerView.frame = box.bounds
  }

  private func place(in box: NSView) {
    for view in box.subviews { view.removeFromSuperview() }
    tab.containerView.removeFromSuperview()
    tab.containerView.frame = box.bounds
    tab.containerView.autoresizingMask = [.width, .height]
    box.addSubview(tab.containerView)
    tab.reparent()
  }
}
