import Foundation

/// A value the server may grow new cases for, which reads as a fallback, or keeps what it was,
/// rather than failing the whole decode.
public protocol OpenEnum: RawRepresentable, Decodable where RawValue == String {
  init(unknown: String)
}

extension OpenEnum {
  public init(from decoder: any Decoder) throws {
    let raw = try decoder.singleValueContainer().decode(String.self)

    self = Self(rawValue: raw) ?? Self(unknown: raw)
  }
}
