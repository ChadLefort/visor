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
    case output
    case head
    case messages
  }

  public static let split = "messages"
  private static let decoder = JSONDecoder()

  private var head: [String: JSONValue]?
  private var partialUTF16Count = 0
  private var partialHeadStale = false
  private var revision = -1
  public private(set) var snapshot: ConversationSnapshot?
  public private(set) var change = Change.messages

  public init() {}

  public mutating func reset() {
    head = nil
    partialUTF16Count = 0
    partialHeadStale = false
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
      let summary = error.summary

      Diagnostics.recordFailure(
        category: .stream, area: "conversation", kind: Log.errorType(error),
        message: "unreadable conversation event: \(summary)")
      reset()

      return .unreadable(summary)
    } catch let nested as Nested {
      let summary = nested.error.summary(below: nested.depth)

      Diagnostics.recordFailure(
        category: .stream, area: "conversation", kind: Log.errorType(nested.error),
        message: "unreadable conversation event: \(summary)")
      reset()

      return .unreadable(summary)
    } catch {
      return restart()
    }
  }

  private mutating func whole(_ data: Data) throws -> Outcome {
    let whole: Whole

    do {
      whole = try Self.decoder.decode(Whole.self, from: data)
    } catch {
      guard
        let error = error as? DecodingError,
        (try? Self.decoder.decode(Envelope.self, from: data))?.revision == revision + 1
      else { return restart() }

      throw Nested(error: error, depth: 1)
    }

    guard whole.revision == revision + 1 else { return restart() }

    head = whole.head
    partialUTF16Count = whole.value.partial.utf16.count
    partialHeadStale = false
    revision = whole.revision
    snapshot = whole.value
    change = .messages

    return .updated
  }

  private mutating func patch(_ data: Data) throws -> Outcome {
    guard var head, var typed = snapshot else { return restart() }

    let patch: SnapshotPatch<Message>

    do {
      patch = try Self.decoder.decode(SnapshotPatch<Message>.self, from: data)
    } catch {
      guard
        let error = error as? DecodingError,
        (try? Self.decoder.decode(SnapshotPatch<JSONValue>.self, from: data))?.revision == revision + 1
      else { return restart() }

      throw Nested(error: error, depth: 2)
    }

    guard patch.revision == revision + 1 else { return restart() }

    let texts = patch.text ?? []

    if patch.onlyGrowsText, patch.grow.isEmpty, texts.count == 1, let append = texts.first, append.key == "partial" {
      guard case .string = head["partial"], append.from == partialUTF16Count else { return restart() }

      snapshot = nil
      typed.partial.append(append.tail)
      partialUTF16Count += append.tail.utf16.count
      partialHeadStale = true
      revision = patch.revision
      change = .partial
      snapshot = typed

      return .updated
    }

    if partialHeadStale {
      head["partial"] = .string(typed.partial)
      partialHeadStale = false
    }

    guard
      let messages = patch.list(typed.messages),
      let next = patch.fields(head, split: Self.split)
    else { return restart() }

    if patch.onlyGrowsText && patch.grow.isEmpty && texts.allSatisfy({ $0.key == "partial" }) {
      typed.partial = next["partial"]?.string ?? typed.partial
      change = .partial
    } else if patch.onlyGrowsText, texts.isEmpty, let printed = Self.printed(typed, grownBy: patch.grow, in: next) {
      typed = printed
      change = .output
    } else {
      if !patch.set.isEmpty || !patch.unset.isEmpty || !texts.isEmpty || !patch.grow.isEmpty {
        var empty = next

        empty[Self.split] = .array([])
        typed = try JSONValue.object(empty).decode(ConversationSnapshot.self)
      }

      typed.messages = messages
      change = patch.keepsList ? .head : .messages
    }

    self.head = next
    partialUTF16Count = typed.partial.utf16.count
    revision = patch.revision
    snapshot = typed

    return .updated
  }

  private static func printed(
    _ snapshot: ConversationSnapshot, grownBy growths: [SnapshotPatch<Message>.Growth], in head: [String: JSONValue]
  ) -> ConversationSnapshot? {
    var snapshot = snapshot

    for growth in growths {
      guard growth.path.count == 3, growth.path[2] == .key("output") else { return nil }

      switch (growth.path[0], growth.path[1]) {
      case (.key("tools"), .index(let index)):
        guard snapshot.tools.indices.contains(index), let output = head["tools"]?.array?[index]["output"]?.string
        else { return nil }

        snapshot.tools[index].output = output
      case (.key("shells"), .key(let id)):
        guard snapshot.shells?[id] != nil, let output = head["shells"]?[id]?["output"]?.string else { return nil }

        snapshot.shells?[id]?.output = output
      default: return nil
      }
    }

    return snapshot
  }

  private mutating func restart() -> Outcome {
    let rev = revision

    Log.stream.info("conversation revision gap at rev=\(rev), restarting")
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

// oxlint-disable-next-line visor/comments -- JSONDecoder parses the data once, however often its containers are read
/// A snapshot read once: typed, and its head (all but the messages) kept as JSON for patches to apply to.
private struct Whole: Decodable {
  private enum CodingKeys: String, CodingKey { case revision, value }

  private struct Field: CodingKey {
    let stringValue: String
    var intValue: Int? { nil }

    init(stringValue: String) { self.stringValue = stringValue }
    init?(intValue: Int) { nil }
  }

  let revision: Int
  let value: ConversationSnapshot
  let head: [String: JSONValue]

  init(from decoder: any Decoder) throws {
    let container = try decoder.container(keyedBy: CodingKeys.self)
    let raw = try container.nestedContainer(keyedBy: Field.self, forKey: .value)

    revision = try container.decode(Int.self, forKey: .revision)
    value = try container.decode(ConversationSnapshot.self, forKey: .value)
    head = try raw.allKeys.filter { $0.stringValue != ConversationFeed.split }.reduce(into: [:]) { head, key in
      head[key.stringValue] = try raw.decode(JSONValue.self, forKey: key)
    }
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
