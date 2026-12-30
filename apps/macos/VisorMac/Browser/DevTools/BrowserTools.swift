import AppKit
import VisorKit
import os

@Observable
final class BrowserTools {
  private(set) var ready = false

  @ObservationIgnored let hosts = BrowserPageHosts()
  @ObservationIgnored private let page: CEFDevToolsClient
  @ObservationIgnored private let opensPage: (URL) -> Void
  @ObservationIgnored private var handle: UnsafeMutableRawPointer?
  @ObservationIgnored private var box: Unmanaged<BrowserTools>?
  @ObservationIgnored private var front: CEFDevToolsClient?
  @ObservationIgnored private var session: String?
  @ObservationIgnored private var element: CGPoint?
  @ObservationIgnored private var created = false
  @ObservationIgnored private var closed = false

  // oxlint-disable-next-line visor/comments -- Chromium keeps extensions out of a private context
  /// The tools share a private page's context, as an extension in them could read the page they inspect.
  init(for page: CEFDevToolsClient, in context: BrowserContext?, opensPage: @escaping (URL) -> Void) {
    self.page = page
    self.opensPage = opensPage
    hosts.draws = { [weak self] in try? await self?.front?.drawn() }

    let box = Unmanaged.passRetained(self)

    self.box = box
    handle = CEFRuntime.shared.createBrowser(
      in: hosts.page, url: "about:blank", context: context?.pointer, callbacks: Self.callbacks, userData: box.toOpaque()
    )
  }

  func inspect(_ element: CGPoint) {
    self.element = element

    if session != nil { reveal() }
  }

  func dress() {
    let look = DevToolsLook.current

    call(
      "Emulation.setEmulatedMedia", ["features": [["name": "prefers-color-scheme", "value": look.scheme]]])

    if let script = try? look.script() {
      call("Page.addScriptToEvaluateOnNewDocument", ["source": script, "runImmediately": true])
    }
  }

  func close() {
    if let session { page.closeSession(session) }

    session = nil
    front?.invalidate()
    front = nil
    hosts.page.removeFromSuperview()
    closed = true

    if created || handle == nil { end() }
  }

  // oxlint-disable-next-line visor/comments -- Chromium keeps an unretained pointer to the view it is making a browser in
  /// Tools closed before Chromium made their browser end once it has, as it still draws into their view until then.
  private func end() {
    if let handle {
      CEFRuntime.shared.closeBrowser(handle)
      CEFRuntime.shared.destroyTab(handle)
      self.handle = nil
    }

    box?.release()
    box = nil
  }

  private func open() {
    created = true

    if closed { return end() }

    guard let handle, let front = CEFDevToolsClient(tabHandle: handle) else { return }

    self.front = front
    _ = front.addListener { [weak self] method, params in
      if method == "Runtime.bindingCalled" { self?.answer(params) }
    } onDetached: {
    }

    Task {
      do {
        try await front.send("Page.enable")
        try await front.send("Runtime.enable")
        try await front.send("Runtime.addBinding", params: ["name": DevToolsLink.binding])

        let link = DevToolsLink.script(tab: await inspectedTab())

        try await front.send("Page.addScriptToEvaluateOnNewDocument", params: ["source": link])
        dress()
        // oxlint-disable-next-line visor/comments -- Chromium drops scripts registered while a page is on its way
        // This answer comes after the look before it was taken, so the front end never draws without either.
        try await front.send("Page.getFrameTree")
        CEFRuntime.shared.navigate(self.handle, to: DevToolsLink.page)
      } catch {
        Log.browser.error("The developer tools didn't start: \(error.localizedDescription)")
      }
    }
  }

  private func inspectedTab() async -> Int? {
    do {
      guard ExtensionLibrary.shared.isOn(StoreExtension.react) else { return nil }

      return try await ExtensionTab.id(of: page, for: "chrome-extension://\(StoreExtension.react)")
    } catch {
      Log.browser.error("React Developer Tools can't tell which tab this is: \(error, privacy: .public)")

      return nil
    }
  }

  private func answer(_ params: Data) {
    struct Call: Decodable { let payload: String }

    guard let call = try? JSONDecoder().decode(Call.self, from: params) else { return }

    switch DevToolsLink.Asked(call.payload) {
    case .session: Task { await attach() }
    case .page(let url): opensPage(url)
    case .message(let message): page.post(message)
    case nil: break
    }
  }

  private func attach() async {
    if let session { page.closeSession(session) }

    session = nil

    let opened = try? await page.openSession { [weak self] message in
      self?.run(try? DevToolsLink.receive(message))
    }

    guard let opened else { return Log.browser.error("The developer tools couldn't attach to the page") }

    guard front != nil else { return page.closeSession(opened) }

    session = opened
    run(try? DevToolsLink.attach(opened))
    reveal()
    try? await front?.drawn()
    ready = true
  }

  private func reveal() {
    if let element { run(DevToolsLink.inspect(element)) }

    element = nil
  }

  private func run(_ script: String?) {
    if let script { call("Runtime.evaluate", ["expression": script]) }
  }

  private func call(_ method: String, _ params: [String: Any]) { front?.post(method, params) }

  private static let callbacks = {
    var callbacks = visor_cef_callbacks_t()

    callbacks.on_created = { user, _ in BrowserTools.from(user)?.open() }
    callbacks.on_before_popup = { user, address in
      guard let address, let url = URL(string: String(cString: address)) else { return }

      BrowserTools.from(user)?.opensPage(url)
    }

    return callbacks
  }()

  private static func from(_ user: UnsafeMutableRawPointer?) -> BrowserTools? {
    user.map { Unmanaged<BrowserTools>.fromOpaque($0).takeUnretainedValue() }
  }
}
