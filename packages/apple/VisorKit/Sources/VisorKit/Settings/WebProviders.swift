import Foundation

public enum WebProviders {
  public static var automatic: String { Contract.shared.webProviders.automatic }
  public static var search: WebProviderChoices { Contract.shared.webProviders.search }
  public static var fetch: WebProviderChoices { Contract.shared.webProviders.fetch }
}

struct WebProviderRules: Decodable, Sendable {
  let automatic: String
  let search: WebProviderChoices
  let fetch: WebProviderChoices
}

public struct WebProviderChoices: Decodable, Sendable {
  public let choices: [ContractChoice]
  public let automatic: String

  public func label(_ id: String?) -> String {
    guard let id else { return WebProviders.automatic }

    return choices.first { $0.id == id }?.label ?? id
  }
}

public struct WebKeys: Sendable, Equatable {
  let found: [String: Bool]

  public var status: String {
    WebProviders.search.choices.compactMap { choice in
      found[choice.id].map { "\(choice.label) key \($0 ? "found" : "missing")." }
    }
    .joined(separator: " ")
  }
}

struct WebKeysAnswer: Decodable {
  let webKeys: [String: Bool]?

  var keys: WebKeys { WebKeys(found: webKeys ?? [:]) }
}

extension VisorClient {
  public func webKeys() async throws -> WebKeys {
    try await get("/api/capabilities", as: WebKeysAnswer.self).keys
  }
}
