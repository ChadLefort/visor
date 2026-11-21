import Foundation

/// Rebuilds a conversation from its stream: a whole snapshot, then patches in revision order.
/// A patch that doesn't follow or doesn't fit asks for a fresh start, which the server answers
/// with a new snapshot. A conversation this build's models can't read says where instead, since
/// starting again would only read the same thing.
public struct ConversationFeed: Sendable {
  public enum Outcome: Sendable, Equatable {
    case updated
    case ignored
    /// Start again: drop the state and reconnect.
    case restart
    /// What the server sent doesn't match this build's models, at this point, like "messages.3.role: …".
    case unreadable(String)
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
    do {
      switch event.kind {
      case .snapshot: return try whole(event.data)
      case .patch: return try patch(event.data)
      default: return .ignored
      }
    } catch let error as DecodingError {
      reset()

      return .unreadable(error.summary)
    } catch {
      return restart()
    }
  }

  private mutating func whole(_ data: String) throws -> Outcome {
    guard
      let whole = try? JSONDecoder().decode(StreamSnapshot.self, from: Data(data.utf8)),
      whole.revision == revision + 1
    else { return restart() }

    let typed = try JSONValue.object(whole.value).decode(ConversationSnapshot.self)

    raw = whole.value
    revision = whole.revision
    snapshot = typed

    return .updated
  }

  private mutating func patch(_ data: String) throws -> Outcome {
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
      typed = try Self.rebuild(typed, next, patch)
    }

    self.raw = next
    revision = patch.revision
    snapshot = typed

    return .updated
  }

  // Decodes only the new messages, and the rest without the transcript, which is the long part.
  private static func rebuild(
    _ typed: ConversationSnapshot, _ next: [String: JSONValue], _ patch: SnapshotPatch
  ) throws -> ConversationSnapshot {
    var messages = typed.messages

    if let append = patch.append {
      messages = Array(messages.prefix(append.from)) + (try JSONValue.array(append.items).decode([Message].self))
    }

    var head = next

    head[split] = .array([])

    var rebuilt = try JSONValue.object(head).decode(ConversationSnapshot.self)

    rebuilt.messages = messages

    return rebuilt
  }

  private mutating func restart() -> Outcome {
    reset()

    return .restart
  }
}
