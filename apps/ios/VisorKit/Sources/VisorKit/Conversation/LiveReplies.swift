import Foundation

/// A reply that types as it arrives, under a key it keeps from its first text to the end.
public struct LiveReply: Hashable, Sendable {
  public let key: String
  /// Whether it types from nothing; one that was already streaming when the screen opened shows
  /// what was there whole.
  public let fresh: Bool
}

/// Which replies type as they arrive, given the latest messages and streaming text, as the web's
/// `useLiveReplies.ts` follows them. A reply that finishes takes over the streaming one's key, so the
/// typing carries on through the hand-over, and one that arrives whole with nothing streamed before
/// it types from the start.
public struct LiveReplies: Equatable, Sendable {
  /// The first message there when the screen opened; older ones loaded later never type.
  private var first: String?
  /// Replies already counted, whether they were there at the start or have come in since.
  private var known: Set<String>
  /// Stored replies that came in while the screen was open, by id.
  public private(set) var stored: [String: LiveReply] = [:]
  /// The reply streaming now.
  public private(set) var partial: LiveReply?
  private var count = 1

  public init(opening messages: [Message], partial: String) {
    first = messages.first?.id
    known = Set(messages.filter(Self.isReply).map(\.id))
    // Streaming before the screen opened, so what's there already shows whole.
    if !partial.isEmpty { self.partial = LiveReply(key: "reply-0", fresh: false) }
  }

  private static func isReply(_ message: Message) -> Bool { message.role == .assistant && message.source == nil }

  public func following(_ messages: [Message], partial text: String) -> LiveReplies {
    var next = self
    let start = messages.firstIndex { $0.id == first } ?? -1
    let arrived = messages.enumerated().filter { index, message in
      index > start && Self.isReply(message) && !known.contains(message.id)
    }
    .map(\.element)

    if let latest = arrived.last {
      next.known.formUnion(arrived.map(\.id))
      let reply = next.partial ?? next.fresh()

      next.stored[latest.id] = reply
      next.partial = nil
    }

    if text.isEmpty {
      next.partial = nil
    } else if next.partial == nil {
      next.partial = next.fresh()
    }

    return next
  }

  private mutating func fresh() -> LiveReply {
    defer { count += 1 }

    return LiveReply(key: "reply-\(count)", fresh: true)
  }
}
