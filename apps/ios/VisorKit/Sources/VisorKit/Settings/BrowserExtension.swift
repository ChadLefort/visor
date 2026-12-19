import Foundation

public struct ExtensionPairing: Decodable, Sendable, Hashable, Identifiable {
  public let id: String
  public let extensionId: String
  public let createdAt: Double
  public let revokedAt: Double?
}

public struct ExtensionCode: Decodable, Sendable, Hashable {
  public let code: String
  public let expiresAt: Double
}

public struct ControlledTab: Decodable, Sendable, Hashable {
  public let sourceOrigin: String?

  public var host: String? { sourceOrigin.flatMap(URL.init(string:))?.host(percentEncoded: false) }
}

extension VisorClient {
  public func extensionPairings() async throws -> [ExtensionPairing] {
    nonisolated struct Answer: Decodable { let pairings: [ExtensionPairing] }

    return try await get("/api/browser-extension/pairings", as: Answer.self).pairings
  }

  public func newExtensionCode() async throws -> ExtensionCode {
    try await post("/api/browser-extension/pairings", ["approve": true])
  }

  public func controlledTabs(_ conversation: String) async throws -> [ControlledTab] {
    nonisolated struct Answer: Decodable { let tabs: [ControlledTab] }

    let path =
      conversation.addingPercentEncoding(withAllowedCharacters: .urlPathAllowed.subtracting(["/"])) ?? conversation

    return try await get("/api/browser-extension/tabs/\(path)", as: Answer.self).tabs
  }

  public func revokeExtension(_ id: String) async throws {
    try await data(for: request("/api/browser-extension/pairings/\(id)", method: "DELETE"))
  }
}
