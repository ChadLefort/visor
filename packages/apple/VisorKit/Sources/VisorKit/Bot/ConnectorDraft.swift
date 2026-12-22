import Foundation

extension Connector {
  public struct Field: Sendable, Hashable, Identifiable {
    public enum Kind: Sendable {
      case text, secret, block
    }

    public let key: String
    public var kind = Kind.text
    public var savedKey: String?
    public var sentEmpty = false
    public var verbatim = false

    public var id: String { key }
  }

  public var fields: [Field] {
    let address = Field(key: "url", sentEmpty: true)

    return switch self {
    case .beszel, .homeAssistant: [address, Field(key: "token", kind: .secret, savedKey: "tokenSet")]
    case .discord: [Field(key: "token", kind: .secret, savedKey: "tokenSet"), Field(key: "homeChannel")]
    case .google: [Field(key: "credentials", kind: .block, savedKey: "credentialsSet")]
    case .immich: [address, Field(key: "key", kind: .secret, savedKey: "keySet")]
    case .vault:
      [
        address, Field(key: "clientId"), Field(key: "clientSecret", kind: .secret, savedKey: "secretSet"),
        Field(key: "password", kind: .secret, savedKey: "passwordSet", verbatim: true),
        Field(key: "collection", sentEmpty: true),
      ]
    }
  }

  private var choices: [String] { self == .homeAssistant ? ["model", "fast", "voicePe"] : [] }

  private var removesToken: Bool { self == .discord || self == .homeAssistant }

  public struct Draft: Sendable, Hashable {
    public var text: [String: String]
    public var choices: [String: JSONValue]
    public var removing = false

    public init(_ connector: Connector, _ settings: Settings) {
      text = Dictionary(
        uniqueKeysWithValues: connector.fields.map {
          ($0.key, $0.kind == .text ? settings.values[$0.key]?.string ?? "" : "")
        })
      choices = settings.values.filter { connector.choices.contains($0.key) }
    }
  }

  public func changes(_ draft: Draft, from settings: Settings) -> Int {
    let saved = Draft(self, settings)

    return fields.count { draft.text[$0.key] != saved.text[$0.key] }
      + choices.count { draft.choices[$0] != saved.choices[$0] } + (draft.removing ? 1 : 0)
  }

  public func update(_ draft: Draft) -> [String: JSONValue] {
    if draft.removing, !removesToken { return ["remove": .bool(true)] }

    var update = choices.reduce(into: [String: JSONValue]()) { $0[$1] = draft.choices[$1] ?? .null }

    for field in fields where !(draft.removing && field.kind == .secret) {
      let typed = draft.text[field.key] ?? ""
      let sent = field.verbatim ? typed : typed.trimmingCharacters(in: .whitespacesAndNewlines)

      if field.sentEmpty || !sent.isEmpty { update[field.key] = .string(sent) }
    }

    if draft.removing { update["removeToken"] = .bool(true) }

    return update
  }
}
