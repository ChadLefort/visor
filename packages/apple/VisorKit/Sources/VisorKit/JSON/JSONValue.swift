import CoreFoundation
import Foundation

public enum JSONValue: Sendable, Hashable {
  case null
  case bool(Bool)
  case number(Double)
  case string(String)
  case array([JSONValue])
  case object([String: JSONValue])

  private static let encoder = JSONEncoder()
  private static let decoder = JSONDecoder()

  public var string: String? {
    if case .string(let value) = self { return value }

    return nil
  }

  public var number: Double? {
    if case .number(let value) = self { return value }

    return nil
  }

  // oxlint-disable-next-line visor/comments -- Swift traps on Int(_:) for a Double no Int can hold
  /// The number as an `Int`, or nothing when it has a fraction or no `Int` can hold it.
  public var integer: Int? { number.flatMap { Int(exactly: $0) } }

  public var bool: Bool? {
    if case .bool(let value) = self { return value }

    return nil
  }

  public var array: [JSONValue]? {
    if case .array(let value) = self { return value }

    return nil
  }

  public var object: [String: JSONValue]? {
    if case .object(let value) = self { return value }

    return nil
  }

  public subscript(key: String) -> JSONValue? { object?[key] }

  init?(jsonObject raw: Any) {
    switch raw {
    case is NSNull:
      self = .null
    case let string as String:
      self = .string(string)
    case let number as NSNumber:
      if CFGetTypeID(number) == CFBooleanGetTypeID() {
        self = .bool(number.boolValue)
      } else {
        self = .number(number.doubleValue)
      }
    case let array as [Any]:
      var items: [JSONValue] = []

      items.reserveCapacity(array.count)

      for element in array {
        guard let item = JSONValue(jsonObject: element) else { return nil }

        items.append(item)
      }

      self = .array(items)
    case let object as [String: Any]:
      var mapped: [String: JSONValue] = [:]

      mapped.reserveCapacity(object.count)

      for (key, value) in object {
        guard let item = JSONValue(jsonObject: value) else { return nil }

        mapped[key] = item
      }

      self = .object(mapped)
    default:
      return nil
    }
  }

  public static func parse(_ text: String) -> JSONValue? {
    guard !text.isEmpty else { return nil }

    return parse(Data(text.utf8))
  }

  static func parse(_ data: Data) -> JSONValue? {
    guard let raw = try? JSONSerialization.jsonObject(with: data, options: .fragmentsAllowed) else {
      return nil
    }

    return JSONValue(jsonObject: raw)
  }

  public static func encoding(_ value: some Encodable) -> JSONValue {
    (try? encoder.encode(value)).flatMap(parse) ?? .null
  }

  public func decode<T: Decodable>(_ type: T.Type) throws -> T {
    try Self.decoder.decode(type, from: Self.encoder.encode(self))
  }
}

extension JSONValue: Codable {
  public init(from decoder: any Decoder) throws {
    let container = try decoder.singleValueContainer()

    if container.decodeNil() {
      self = .null
    } else if let value = try? container.decode(Bool.self) {
      self = .bool(value)
    } else if let value = try? container.decode(Double.self) {
      self = .number(value)
    } else if let value = try? container.decode(String.self) {
      self = .string(value)
    } else if let value = try? container.decode([JSONValue].self) {
      self = .array(value)
    } else {
      self = .object(try container.decode([String: JSONValue].self))
    }
  }

  public func encode(to encoder: any Encoder) throws {
    var container = encoder.singleValueContainer()

    switch self {
    case .null: try container.encodeNil()
    case .bool(let value): try container.encode(value)
    case .number(let value): try container.encode(value)
    case .string(let value): try container.encode(value)
    case .array(let value): try container.encode(value)
    case .object(let value): try container.encode(value)
    }
  }
}
