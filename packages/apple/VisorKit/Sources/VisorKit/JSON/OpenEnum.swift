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
