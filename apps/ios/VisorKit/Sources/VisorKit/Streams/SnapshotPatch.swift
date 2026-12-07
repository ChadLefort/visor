import Foundation

public struct SnapshotPatch<Item: Decodable & Sendable>: Decodable, Sendable {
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
    public let items: [Item]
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

  public var onlyGrowsText: Bool { drop == nil && append == nil && set.isEmpty && unset.isEmpty }

  public var keepsList: Bool { drop == nil && append == nil }

  public func list(_ list: [Item]) -> [Item]? {
    guard (drop ?? 0) <= list.count else { return nil }

    var list = list

    if let drop { list.removeFirst(drop) }

    if let append {
      guard append.from <= list.count else { return nil }

      list = Array(list.prefix(append.from)) + append.items
    }

    return list
  }

  public func fields(_ base: [String: JSONValue], split: String) -> [String: JSONValue]? {
    let removed = Set(unset)
    var tails: [String: String] = [:]

    for append in text ?? [] {
      guard
        case .string(let current) = base[append.key],
        current.utf16.count == append.from,
        append.key != split,
        tails[append.key] == nil,
        set[append.key] == nil,
        !removed.contains(append.key)
      else { return nil }

      tails[append.key] = current + append.tail
    }

    var value = base

    for (key, entry) in set { value[key] = entry }

    for (key, text) in tails { value[key] = .string(text) }

    value.removeValue(forKey: split)

    for key in removed { value.removeValue(forKey: key) }

    return value
  }
}

public func applyPatch(
  _ base: [String: JSONValue], _ patch: SnapshotPatch<JSONValue>, split: String
) -> [String: JSONValue]? {
  guard
    case .array(let list) = base[split], let list = patch.list(list), var value = patch.fields(base, split: split)
  else { return nil }

  if !patch.unset.contains(split) { value[split] = .array(list) }

  return value
}
