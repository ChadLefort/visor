import Foundation

public struct StreamSnapshot: Decodable, Sendable {
  public let revision: Int
  public let value: [String: JSONValue]
}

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
  public let drop: Int?
  public let append: Append?
  public let set: [String: JSONValue]
  public let unset: [String]

  enum CodingKeys: String, CodingKey { case revision, text, drop, append, set, unset }

  public init(from decoder: any Decoder) throws {
    let container = try decoder.container(keyedBy: CodingKeys.self)

    revision = try container.decode(Int.self, forKey: .revision)
    text = try container.decodeIfPresent([TextAppend].self, forKey: .text)
    drop = try container.decodeIfPresent(Int.self, forKey: .drop)
    append = try container.decodeIfPresent(Append.self, forKey: .append)
    set = try container.decodeIfPresent([String: JSONValue].self, forKey: .set) ?? [:]
    unset = try container.decodeIfPresent([String].self, forKey: .unset) ?? []

    guard revision > 0, (drop ?? 1) > 0, (append?.from ?? 0) >= 0, text?.allSatisfy({ $0.from >= 0 }) ?? true else {
      throw DecodingError.dataCorrupted(.init(codingPath: [], debugDescription: "Bad patch"))
    }
  }
}

public func applyPatch(
  _ base: [String: JSONValue], _ patch: SnapshotPatch, split: String
) -> [String: JSONValue]? {
  guard case .array(var list) = base[split], (patch.drop ?? 0) <= list.count else { return nil }

  if let drop = patch.drop { list.removeFirst(drop) }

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
