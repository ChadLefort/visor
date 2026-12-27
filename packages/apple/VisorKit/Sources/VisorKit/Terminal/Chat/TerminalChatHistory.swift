import Foundation

public struct TerminalChatHistory: Sendable {
  public private(set) var messages: [Message] = []
  public private(set) var limit: Int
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
