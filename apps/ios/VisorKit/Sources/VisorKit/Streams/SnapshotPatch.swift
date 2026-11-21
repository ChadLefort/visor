import Foundation

/// A whole value from a stream that patches it after, with the revision it starts at.
public struct StreamSnapshot: Decodable, Sendable {
  public let revision: Int
  public let value: [String: JSONValue]
}

/// What changed since the last snapshot or patch, as `packages/shared/src/snapshot-patch.ts` sends it.
public struct SnapshotPatch: Decodable, Sendable {
  public struct TextAppend: Decodable, Sendable {
    public let key: String
    /// Where the tail goes, in UTF-16 code units, as JavaScript counts a string's length.
    public let from: Int
    public let tail: String

    public init(from decoder: any Decoder) throws {
      var container = try decoder.unkeyedContainer()

      key = try container.decode(String.self)
      from = try container.decode(Int.self)
      tail = try container.decode(String.self)
    }
  }

  public struct Append: Decodable, Sendable {
    public let from: Int
    public let items: [JSONValue]
  }

  public let revision: Int
  public let text: [TextAppend]?
  public let append: Append?
  public let set: [String: JSONValue]
  public let unset: [String]

  enum CodingKeys: String, CodingKey { case revision, text, append, set, unset }

  public init(from decoder: any Decoder) throws {
    let container = try decoder.container(keyedBy: CodingKeys.self)

    revision = try container.decode(Int.self, forKey: .revision)
    text = try container.decodeIfPresent([TextAppend].self, forKey: .text)
    append = try container.decodeIfPresent(Append.self, forKey: .append)
    set = try container.decodeIfPresent([String: JSONValue].self, forKey: .set) ?? [:]
    unset = try container.decodeIfPresent([String].self, forKey: .unset) ?? []

    guard revision > 0, (append?.from ?? 0) >= 0, text?.allSatisfy({ $0.from >= 0 }) ?? true else {
      throw DecodingError.dataCorrupted(.init(codingPath: [], debugDescription: "Bad patch"))
    }
  }
}

/// A patch laid over the value rebuilt so far, or nil when it doesn't fit it, which means
/// starting again from a whole snapshot. The same rules as the TypeScript `applyPatch`.
public func applyPatch(
  _ base: [String: JSONValue], _ patch: SnapshotPatch, split: String
) -> [String: JSONValue]? {
  guard case .array(var list) = base[split] else { return nil }

  if let append = patch.append {
    guard append.from <= list.count else { return nil }

    list = Array(list.prefix(append.from)) + append.items
  }

  let removed = Set(patch.unset)
  var tails: [String: String] = [:]

  for append in patch.text ?? [] {
    guard
      case .string(let current) = base[append.key],
      current.utf16.count == append.from,
      append.key != split,
      tails[append.key] == nil,
      patch.set[append.key] == nil,
      !removed.contains(append.key)
    else { return nil }

    tails[append.key] = current + append.tail
  }

  var value = base

  for (key, entry) in patch.set { value[key] = entry }

  for (key, text) in tails { value[key] = .string(text) }

  value[split] = .array(list)

  for key in removed { value.removeValue(forKey: key) }

  return value
}
