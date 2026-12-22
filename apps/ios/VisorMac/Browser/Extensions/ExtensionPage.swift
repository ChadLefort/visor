import AppKit

// oxlint-disable-next-line visor/comments -- Chromium gives an extension's powers to its own pages only
/// A page of an extension's own, never shown and never listed as a tab.
final class ExtensionPage {
  private let view = NSView(frame: NSRect(x: 0, y: 0, width: 1, height: 1))
  private var created: CheckedContinuation<Void, Never>?
  private var box: Unmanaged<ExtensionPage>?
  private var handle: UnsafeMutableRawPointer?
  private var page: CEFDevToolsClient?

  static func run(_ script: String, at address: String) async throws -> Data {
    let page = try await open(address)

    defer { page.close() }

    return try await page.run(script)
  }

  static func open(_ address: String) async throws -> ExtensionPage {
    let page = ExtensionPage()

    do {
      try await page.load(address)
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

  func close() {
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

  private func load(_ address: String) async throws {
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

    if let problem = try await page.send("Page.navigate", params: ["url": address])["errorText"] as? String {
      throw CDPError.commandFailed(problem)
    }
  }

  private func opened() {
    created?.resume()
    created = nil
  }

  private static let callbacks = VisorCEFCallbacks(
    onCreated: { user, _ in user.map { Unmanaged<ExtensionPage>.fromOpaque($0).takeUnretainedValue().opened() } }
  )
}
