import Foundation

/// Rebuilds a conversation from its stream: a whole snapshot, then patches in revision order.
/// A patch that doesn't follow or doesn't fit asks for a fresh start, which the server answers
/// with a new snapshot. A conversation this build's models can't read says where instead, since
/// starting again would only read the same thing.
public struct ConversationFeed: Sendable {
  public enum Outcome: Sendable, Equatable {
    case updated
    case ignored
    case restart
    case unreadable(String)
  }

  public enum Change: Sendable, Equatable {
    case partial
    case head
    case messages
  }

  public static let split = "messages"

  private var head: [String: JSONValue]?
  private var revision = -1
  public private(set) var snapshot: ConversationSnapshot?
  public private(set) var change = Change.messages

  public init() {}

  public mutating func reset() {
    head = nil
    revision = -1
    change = .messages
  }

  public mutating func receive(_ event: ServerSentEvent) -> Outcome {
    do {
      switch event.kind {
      case .snapshot: return try whole(Data(event.data.utf8))
      case .patch: return try patch(Data(event.data.utf8))
      default: return .ignored
      }
    } catch let error as DecodingError {
      reset()

      return .unreadable(error.summary)
    } catch let nested as Nested {
      reset()

      return .unreadable(nested.error.summary(below: nested.depth))
    } catch {
      return restart()
    }
  }

  private mutating func whole(_ data: Data) throws -> Outcome {
    let whole: Whole

    do {
      whole = try JSONDecoder().decode(Whole.self, from: data)
    } catch {
      guard
        let error = error as? DecodingError,
        (try? JSONDecoder().decode(Envelope.self, from: data))?.revision == revision + 1
      else { return restart() }

      throw Nested(error: error, depth: 1)
    }

    guard whole.revision == revision + 1 else { return restart() }

    head = whole.value.head
    revision = whole.revision
    snapshot = whole.value.snapshot
    change = .messages

    return .updated
  }

  private mutating func patch(_ data: Data) throws -> Outcome {
    guard let head, var typed = snapshot else { return restart() }

    let patch: SnapshotPatch<Message>

    do {
      patch = try JSONDecoder().decode(SnapshotPatch<Message>.self, from: data)
    } catch {
      guard
        let error = error as? DecodingError,
        (try? JSONDecoder().decode(SnapshotPatch<JSONValue>.self, from: data))?.revision == revision + 1
      else { return restart() }

      throw Nested(error: error, depth: 2)
    }

    guard
      patch.revision == revision + 1,
      let messages = patch.list(typed.messages),
      let next = patch.fields(head, split: Self.split)
    else { return restart() }

    let texts = patch.text ?? []

    // Most patches while a reply streams only grow the reply, so they skip decoding.
    if patch.onlyGrowsText && texts.allSatisfy({ $0.key == "partial" }) {
      typed.partial = next["partial"]?.string ?? typed.partial
      change = .partial
    } else {
      if !patch.set.isEmpty || !patch.unset.isEmpty || !texts.isEmpty {
        var empty = next

        empty[Self.split] = .array([])
        typed = try JSONValue.object(empty).decode(ConversationSnapshot.self)
      }

      typed.messages = messages
      change = patch.keepsList ? .head : .messages
    }

    self.head = next
    revision = patch.revision
    snapshot = typed

    return .updated
  }

  private mutating func restart() -> Outcome {
    reset()

    return .restart
  }
}

// oxlint-disable-next-line visor/comments
// The server's value sits under a snapshot's `value` and a patch's `append.items`, so a summary
// leaves those out to say where in the value it went wrong.
private struct Nested: Error {
  let error: DecodingError
  let depth: Int
}

private struct Whole: Decodable {
  let revision: Int
  let value: Opened
}

private struct Opened: Decodable {
  let head: [String: JSONValue]
  let snapshot: ConversationSnapshot

  init(from decoder: any Decoder) throws {
    snapshot = try ConversationSnapshot(from: decoder)

    let container = try decoder.container(keyedBy: AnyKey.self)
    var head: [String: JSONValue] = [:]

    for key in container.allKeys where key.stringValue != ConversationFeed.split {
      head[key.stringValue] = try container.decode(JSONValue.self, forKey: key)
    }

    self.head = head
  }
}

private struct Envelope: Decodable {
  struct Skipped: Decodable {
    init(from decoder: any Decoder) {}
  }

  let revision: Int
  // swiftlint:disable:next unused_declaration - decoding it checks the snapshot is an object
  let value: [String: Skipped]
}

private struct AnyKey: CodingKey {
  let stringValue: String
  let intValue: Int? = nil

  init?(stringValue: String) { self.stringValue = stringValue }

  init?(intValue: Int) { nil }
}
