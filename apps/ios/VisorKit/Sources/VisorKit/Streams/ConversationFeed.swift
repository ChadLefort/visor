import Foundation

/// Rebuilds a conversation from its stream: a whole snapshot, then patches in revision order.
/// A patch that doesn't follow or doesn't fit asks for a fresh start, which the server answers
/// with a new snapshot.
public struct ConversationFeed: Sendable {
  public enum Outcome: Sendable, Equatable {
    case updated
    case ignored
    /// Start again: drop the state and reconnect.
    case restart
  }

  public static let split = "messages"

  private var raw: [String: JSONValue]?
  private var revision = -1
  public private(set) var snapshot: ConversationSnapshot?

  public init() {}

  /// A new connection starts over, waiting for its snapshot.
  public mutating func reset() {
    raw = nil
    revision = -1
  }

  public mutating func receive(_ event: ServerSentEvent) -> Outcome {
    switch event.event {
    case "snapshot": whole(event.data)
    case "patch": patch(event.data)
    default: .ignored
    }
  }

  private mutating func whole(_ data: String) -> Outcome {
    guard
      let whole = try? JSONDecoder().decode(StreamSnapshot.self, from: Data(data.utf8)),
      whole.revision == revision + 1,
      let typed = try? JSONValue.object(whole.value).decode(ConversationSnapshot.self)
    else { return restart() }

    raw = whole.value
    revision = whole.revision
    snapshot = typed

    return .updated
  }

  private mutating func patch(_ data: String) -> Outcome {
    guard
      let raw, var typed = snapshot,
      let patch = try? JSONDecoder().decode(SnapshotPatch.self, from: Data(data.utf8)),
      patch.revision == revision + 1,
      let next = applyPatch(raw, patch, split: Self.split)
    else { return restart() }

    // Most patches while a reply streams only grow the reply, so they skip decoding.
    let onlyText =
      patch.append == nil && patch.set.isEmpty && patch.unset.isEmpty
      && (patch.text ?? []).allSatisfy { $0.key == "partial" }

    if onlyText {
      typed.partial = next["partial"]?.string ?? typed.partial
    } else {
      guard let rebuilt = Self.rebuild(typed, next, patch) else { return restart() }

      typed = rebuilt
    }

    self.raw = next
    revision = patch.revision
    snapshot = typed

    return .updated
  }

  // Decodes only the new messages, and the rest without the transcript, which is the long part.
  private static func rebuild(
    _ typed: ConversationSnapshot, _ next: [String: JSONValue], _ patch: SnapshotPatch
  ) -> ConversationSnapshot? {
    var messages = typed.messages

    if let append = patch.append {
      guard let added = try? JSONValue.array(append.items).decode([Message].self) else { return nil }

      messages = Array(messages.prefix(append.from)) + added
    }

    var head = next

    head[split] = .array([])

    guard var rebuilt = try? JSONValue.object(head).decode(ConversationSnapshot.self) else { return nil }

    rebuilt.messages = messages

    return rebuilt
  }

  private mutating func restart() -> Outcome {
    reset()

    return .restart
  }
}
