import Foundation

/// What a terminal's chat view shows of its agent's session or a subagent, and how many of the latest
/// messages its stream asks for. The server sends only that many, so each new message pushes the oldest
/// out of its window; the chat keeps showing those, up to the server's most, until the session or the
/// subagent shown changes or a window no longer meets them. The web's `chat-history.ts` keeps the same
/// rules.
public struct TerminalChatHistory: Sendable {
  /// The messages shown, oldest first.
  public private(set) var messages: [Message] = []
  /// How many of the latest messages the stream asks for.
  public private(set) var limit: Int
  /// Whether the last window put messages before the ones shown, as a page of earlier ones does.
  public private(set) var addedEarlier = false
  private var sessionId: String?
  private var agentId: String?
  private var hasEarlier = false
  private let limits: TerminalChatLimits

  public init(limits: TerminalChatLimits = .server) {
    self.limits = limits
    limit = limits.default
  }

  public var canLoadEarlier: Bool { hasEarlier && messages.count < limits.max }

  public mutating func receive(_ snapshot: TerminalChatSnapshot) {
    let first = messages.first?.id

    if snapshot.sessionId == sessionId && snapshot.agentId == agentId {
      messages = Self.joined(messages, snapshot.messages, max: limits.max)
      addedEarlier = (messages.firstIndex { $0.id == first } ?? 0) > 0
    } else {
      messages = snapshot.messages
      addedEarlier = false
    }

    sessionId = snapshot.sessionId
    agentId = snapshot.agentId
    hasEarlier = snapshot.hasEarlier
  }

  /// Asks for a page before the messages shown; false when there's none to ask for.
  public mutating func askEarlier() -> Bool {
    guard canLoadEarlier else { return false }

    limit = min(max(limit, messages.count) + limits.step, limits.max)

    return true
  }

  private static func joined(_ shown: [Message], _ window: [Message], max: Int) -> [Message] {
    guard let first = window.first, let start = shown.firstIndex(where: { $0.id == first.id }), start > 0 else {
      return window
    }

    return Array((shown[..<start] + window).suffix(max))
  }
}
