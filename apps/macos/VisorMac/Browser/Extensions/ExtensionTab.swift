import Foundation

// oxlint-disable-next-line visor/comments -- Chromium tells an extension its tabs' ids, but not the app around it
/// The id an extension knows a tab by. Chromium only says it as the sender of a message, so the extension's own script
/// in the page sends one, and a page of the extension answers with it.
enum ExtensionTab {
  private struct Message: Decodable {
    struct Params: Decodable { let context: World? }

    struct World: Decodable {
      let id: Int
      let origin: String
    }

    struct Reply: Decodable { let result: Value? }

    struct Value: Decodable { let value: Int? }

    let id: Int?
    let method: String?
    let params: Params?
    let result: Reply?
  }

  // oxlint-disable-next-line visor/comments -- Chromium runs no extension's script in such a page
  /// Nothing for a page without the extension's script, like an empty tab or one that failed to load.
  static func id(of page: CEFDevToolsClient, for origin: String) async throws -> Int? {
    let (messages, feed) = AsyncStream.makeStream(of: Message.self)
    let watch = page.addListener { _, _ in
    } onDetached: {
      feed.finish()
    }

    defer { page.removeListener(watch) }

    let session = try await page.openSession { text in
      if let message = try? JSONDecoder().decode(Message.self, from: Data(text.utf8)) { feed.yield(message) }
    }

    defer { page.closeSession(session) }

    var incoming = messages.makeAsyncIterator()
    var world: Int?

    page.post(try command(1, "Runtime.enable", [:], session))

    while let message = await incoming.next(), message.id != 1 {
      if let found = message.params?.context, found.origin == origin { world = found.id }
    }

    guard let world else { return nil }

    let listener = try await ExtensionPage.open("\(origin)/manifest.json")

    defer { listener.close() }

    _ = try await listener.run(
      """
      chrome.runtime.onMessage.addListener((message, sender, answer) => {
        if (message.visor === 'tab') answer(sender.tab.id);
      }), true
      """)
    page.post(
      try command(
        2, "Runtime.evaluate",
        [
          "expression": "chrome.runtime.sendMessage({ visor: 'tab' })", "contextId": world, "awaitPromise": true,
          "returnByValue": true,
        ], session))

    while let message = await incoming.next() {
      if message.id == 2 { return message.result?.result?.value }
    }

    return nil
  }

  private static func command(
    _ id: Int, _ method: String, _ params: [String: Any], _ session: String
  ) throws -> String {
    let command: [String: Any] = ["id": id, "method": method, "params": params, "sessionId": session]

    return String(decoding: try JSONSerialization.data(withJSONObject: command), as: UTF8.self)
  }
}
