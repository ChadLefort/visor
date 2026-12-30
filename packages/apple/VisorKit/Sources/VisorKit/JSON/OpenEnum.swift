import Foundation

public protocol OpenEnum: RawRepresentable, Decodable where RawValue == String {
  init(unknown: String)
}

extension OpenEnum {
  public init(from decoder: any Decoder) throws {
    let raw = try decoder.singleValueContainer().decode(String.self)

    self = Self(rawValue: raw) ?? Self(unknown: raw)
  }
}

public protocol NamedOpenEnum: OpenEnum {
  static var known: [Self] { get }
}

extension NamedOpenEnum {
  public init?(rawValue: String) {
    guard let match = Self.known.first(where: { $0.rawValue == rawValue }) else { return nil }

    self = match
  }
}
