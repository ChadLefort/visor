import Foundation

/// Any JSON value, for what the server sends whole and patches by key.
public enum JSONValue: Sendable, Hashable {
  case null
  case bool(Bool)
  case number(Double)
  case string(String)
  case array([JSONValue])
  case object([String: JSONValue])

  public var string: String? {
    if case .string(let value) = self { return value }

    return nil
  }

  public var number: Double? {
    if case .number(let value) = self { return value }

    return nil
  }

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

  /// Parses JSON text, as `JSON.parse` would, or nil when it isn't JSON.
  public static func parse(_ text: String) -> JSONValue? {
    try? JSONDecoder().decode(JSONValue.self, from: Data(text.utf8))
  }

  /// Decodes a typed value from this one, as if it had arrived on its own.
  public func decode<T: Decodable>(_ type: T.Type) throws -> T {
    try JSONDecoder().decode(type, from: JSONEncoder().encode(self))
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
