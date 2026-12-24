import Foundation

extension Connector {
  public struct FieldWords: Decodable, Sendable {
    public let title: String
    public let prompt: String?
    public let note: String
  }

  struct Words: Decodable, Sendable {
    let about: String
    let fields: [String: FieldWords]
  }

  public var about: String { Contract.shared.connectors[rawValue]?.about ?? "" }

  public func words(_ field: Field) -> FieldWords {
    Contract.shared.connectors[rawValue]?.fields[field.key]
      ?? FieldWords(title: field.key, prompt: nil, note: "")
  }
}
