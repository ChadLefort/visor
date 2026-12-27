import Foundation

extension Connector {
  public struct Field: Sendable, Hashable, Identifiable {
    public enum Kind: Sendable {
      case text, secret, block
    }

    public let key: String
    public var kind = Kind.text
    public var savedKey: String?
    public var optional = false
    public var sentEmpty = false
    public var verbatim = false

    public var id: String { key }

    public func saved(_ settings: Settings) -> Bool { savedKey.flatMap { settings.values[$0]?.bool } ?? false }

    public func shown(_ settings: Settings) -> String {
      guard kind != .text else { return settings.values[key]?.string ?? "Not set" }
      guard saved(settings) else { return "Not set" }

      return settings.values["expiresAt"]?.string.flatMap(ISO8601.date)
        .map { "Saved, good until \($0.formatted(date: .abbreviated, time: .omitted))" } ?? "Saved"
    }
  }

  public var fields: [Field] {
    let address = Field(key: "url", sentEmpty: true)

    return switch self {
    case .beszel, .homeAssistant: [address, Field(key: "token", kind: .secret, savedKey: "tokenSet")]
    case .discord:
      [Field(key: "token", kind: .secret, savedKey: "tokenSet"), Field(key: "homeChannel", optional: true)]
    case .google: [Field(key: "credentials", kind: .block, savedKey: "credentialsSet")]
    case .homepage: []
    case .immich: [address, Field(key: "key", kind: .secret, savedKey: "keySet")]
    case .vault:
      [
        address, Field(key: "clientId"), Field(key: "clientSecret", kind: .secret, savedKey: "secretSet"),
        Field(key: "password", kind: .secret, savedKey: "passwordSet", verbatim: true),
        Field(key: "collection", optional: true, sentEmpty: true),
      ]
    }
  }

  public struct Draft: Sendable, Hashable {
    public var text: [String: String]

    public init(_ connector: Connector, _ settings: Settings) {
      text = Dictionary(
        uniqueKeysWithValues: connector.fields.map {
          ($0.key, $0.kind == .text ? settings.values[$0.key]?.string ?? "" : "")
        })
    }

    fileprivate func typed(_ field: Field) -> String {
      let text = text[field.key] ?? ""

      return field.verbatim ? text : text.trimmingCharacters(in: .whitespacesAndNewlines)
    }
  }

  // oxlint-disable-next-line visor/comments -- the server's rule, in connectors/secrets.ts
  /// Whether the server still has this secret for the address typed. It drops saved ones at a new address.
  public func keeps(_ field: Field, at draft: Draft, from settings: Settings) -> Bool {
    guard field.saved(settings) else { return false }
    guard let saved = settings.values["url"]?.string.flatMap(URL.init(string:)) else { return true }

    let typed = (draft.text["url"] ?? "").trimmingCharacters(in: .whitespacesAndNewlines)

    return URL(string: typed)?.sameOrigin(as: saved) ?? false
  }

  public func missing(_ draft: Draft, from settings: Settings) -> Field? {
    fields.first {
      !$0.optional && draft.typed($0).isEmpty && !($0.kind == .secret && keeps($0, at: draft, from: settings))
    }
  }

  public func canSave(_ draft: Draft, over settings: Settings) -> Bool {
    missing(draft, from: settings) == nil && (settings.connection.state == .error || draft != Draft(self, settings))
  }

  public func update(_ draft: Draft) -> [String: JSONValue] {
    fields.reduce(into: [:]) { update, field in
      let typed = draft.typed(field)

      if field.sentEmpty || !typed.isEmpty { update[field.key] = .string(typed) }
    }
  }

  public func removal(_ settings: Settings) -> [String: JSONValue] {
    switch self {
    case .discord: ["removeToken": .bool(true)]
    case .homeAssistant: ["url": settings.values["url"] ?? .string(""), "removeToken": .bool(true)]
    case .beszel, .google, .homepage, .immich, .vault: ["remove": .bool(true)]
    }
  }
}
