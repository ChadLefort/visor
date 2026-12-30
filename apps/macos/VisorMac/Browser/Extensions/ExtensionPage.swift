import AppKit

// oxlint-disable-next-line visor/comments -- Chromium gives an extension's powers to its own pages only
/// A page of an extension's own that isn't a tab: hidden, or shown in a popover.
final class ExtensionPage {
  let view = NSView(frame: NSRect(x: 0, y: 0, width: 1, height: 1))
  private var created: CheckedContinuation<Void, Never>?
  private var box: Unmanaged<ExtensionPage>?
  private var handle: UnsafeMutableRawPointer?
  private var page: CEFDevToolsClient?
  private var resized: ((NSSize) -> Void)?
  private var asksToClose: (() -> Void)?

  static func run(_ script: String, at address: String) async throws -> Data {
    let page = try await open(address)

    defer { page.close() }

    return try await page.run(script)
  }

  static func open(_ address: String, running script: String? = nil) async throws -> ExtensionPage {
    let page = ExtensionPage()

    do {
      try await page.load(address, running: script)
    } catch {
      page.close()
      throw error
    }

    return page
  }

  func run(_ script: String) async throws -> Data {
    guard let page else { throw CDPError.unavailable }

    let reply = try await page.send(
      "Runtime.evaluate", params: ["expression": script, "awaitPromise": true, "returnByValue": true])

    if let thrown = reply["exceptionDetails"] as? [String: Any] {
      let exception = thrown["exception"] as? [String: Any]

      throw CDPError.commandFailed(exception?["description"] as? String ?? "The extension refused.")
    }

    guard let value = (reply["result"] as? [String: Any])?["value"] else { throw CDPError.invalidReply }

    return try JSONSerialization.data(withJSONObject: value, options: .fragmentsAllowed)
  }

  func post(_ script: String) { page?.post("Runtime.evaluate", ["expression": script]) }

  func listen(to binding: String, _ heard: @escaping (Data) -> Void) async throws {
    guard let page else { throw CDPError.unavailable }

    _ = page.addListener { method, params in
      struct Call: Decodable {
        let name: String
        let payload: String
      }

      guard method == "Runtime.bindingCalled", let call = try? JSONDecoder().decode(Call.self, from: params),
        call.name == binding
      else { return }

      heard(Data(call.payload.utf8))
    } onDetached: {
    }

    try await page.send("Runtime.enable")
    try await page.send("Runtime.addBinding", params: ["name": binding])
  }

  func fit(between smallest: NSSize, and largest: NSSize, resized: @escaping (NSSize) -> Void) {
    self.resized = resized
    CEFRuntime.shared.fitContent(handle, between: smallest, and: largest)
  }

  func drawn() async { try? await page?.drawn() }

  func onClose(_ close: @escaping () -> Void) { asksToClose = close }

  func close() {
    resized = nil
    asksToClose = nil
    page?.invalidate()
    page = nil

    if let handle {
      CEFRuntime.shared.closeBrowser(handle)
      CEFRuntime.shared.destroyTab(handle)
    }

    handle = nil
    box?.release()
    box = nil
  }

  private func load(_ address: String, running script: String?) async throws {
    let box = Unmanaged.passRetained(self)

    self.box = box

    await withCheckedContinuation { created in
      self.created = created
      handle = CEFRuntime.shared.createBrowser(
        in: view, url: "about:blank", context: nil, callbacks: Self.callbacks, userData: box.toOpaque())

      if handle == nil { opened() }
    }

    guard let handle, let page = CEFDevToolsClient(tabHandle: handle) else { throw CDPError.unavailable }

    self.page = page

    if let script {
      try await page.send("Page.enable")
      try await page.send("Page.addScriptToEvaluateOnNewDocument", params: ["source": script])
    }

    if let problem = try await page.send("Page.navigate", params: ["url": address])["errorText"] as? String {
      throw CDPError.commandFailed(problem)
    }
  }

  private func opened() {
    created?.resume()
    created = nil
  }

  private static func page(_ user: UnsafeMutableRawPointer?) -> ExtensionPage? {
    user.map { Unmanaged<ExtensionPage>.fromOpaque($0).takeUnretainedValue() }
  }

  private static let callbacks = {
    var callbacks = visor_cef_callbacks_t()

    callbacks.on_created = { user, _ in page(user)?.opened() }
    callbacks.on_auto_resize = { user, width, height in
      page(user)?.resized?(NSSize(width: Int(width), height: Int(height)))
    }
    callbacks.on_close_asked = { user in page(user)?.asksToClose?() }

    return callbacks
  }()
}
