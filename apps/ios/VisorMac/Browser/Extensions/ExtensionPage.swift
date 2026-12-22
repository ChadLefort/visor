import AppKit

// oxlint-disable-next-line visor/comments -- Chromium gives an extension's powers to its own pages only
/// A page of an extension's own, never shown and never listed as a tab, open for as long as one script runs in it.
final class ExtensionPage {
  private let view = NSView(frame: NSRect(x: 0, y: 0, width: 1, height: 1))
  private var created: CheckedContinuation<Void, Never>?

  static func run(_ script: String, at address: String) async throws -> Data {
    try await ExtensionPage().run(script, at: address)
  }

  private func run(_ script: String, at address: String) async throws -> Data {
    let box = Unmanaged.passRetained(self)

    defer { box.release() }

    var handle: UnsafeMutableRawPointer?

    await withCheckedContinuation { created in
      self.created = created
      handle = CEFRuntime.shared.createBrowser(
        in: view, url: "about:blank", context: nil, callbacks: Self.callbacks, userData: box.toOpaque())

      if handle == nil { opened() }
    }

    guard let handle else { throw CDPError.unavailable }

    defer {
      CEFRuntime.shared.closeBrowser(handle)
      CEFRuntime.shared.destroyTab(handle)
    }

    guard let page = CEFDevToolsClient(tabHandle: handle) else { throw CDPError.unavailable }

    defer { page.invalidate() }

    if let problem = try await page.send("Page.navigate", params: ["url": address])["errorText"] as? String {
      throw CDPError.commandFailed(problem)
    }

    let reply = try await page.send(
      "Runtime.evaluate", params: ["expression": script, "awaitPromise": true, "returnByValue": true])

    if let thrown = reply["exceptionDetails"] as? [String: Any] {
      let exception = thrown["exception"] as? [String: Any]

      throw CDPError.commandFailed(exception?["description"] as? String ?? "The extension refused.")
    }

    guard let value = (reply["result"] as? [String: Any])?["value"] else { throw CDPError.invalidReply }

    return try JSONSerialization.data(withJSONObject: value, options: .fragmentsAllowed)
  }

  private func opened() {
    created?.resume()
    created = nil
  }

  private static let callbacks = VisorCEFCallbacks(
    onCreated: { user, _ in user.map { Unmanaged<ExtensionPage>.fromOpaque($0).takeUnretainedValue().opened() } }
  )
}
