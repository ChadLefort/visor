import Foundation

extension Connector {
  public struct FieldWords: Decodable, Sendable {
    public let title: String
    public let prompt: String?
    public let note: String
  }

  struct Words: Decodable, Sendable {
    let name: String
    let pitch: String
    let uses: [String]
    let about: String
    let fields: [String: FieldWords]
  }

  private var words: Words? { Contract.shared.connectors[rawValue] }

  public var name: String { words?.name ?? rawValue }
  public var pitch: String { words?.pitch ?? "" }
  public var about: String { words?.about ?? "" }
  public var places: [String] { words?.uses.compactMap { Contract.shared.bot.places[$0] } ?? [] }

  public func words(_ field: Field) -> FieldWords {
    words?.fields[field.key] ?? FieldWords(title: field.key, prompt: nil, note: "")
  }
}
