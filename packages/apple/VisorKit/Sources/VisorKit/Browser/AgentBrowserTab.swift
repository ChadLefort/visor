import Foundation

public enum AgentBrowserTab {
  private static let browserLength = 36

  public static func opened(from opener: String) -> String {
    let number = UInt32.random(in: .min ... .max)
    let digits = String(number, radix: 16)

    return "\(opener.prefix(browserLength))-\(String(repeating: "0", count: 8 - digits.count))\(digits)"
  }
}

extension VisorClient {
  public func addBrowserTab(_ tab: String, to chat: String) async throws {
    try await send(Self.conversationPath(chat, "browser-tab"), ["action": "add", "tab": tab])
  }
}
