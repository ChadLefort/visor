import Foundation

public struct HomepageSettings: Decodable, Sendable, Hashable {
  public let keySet: Bool
  public let connection: Connection

  public static var keyAbout: String { Contract.shared.homepageKeyAbout }
}

extension VisorClient {
  public func homepage() async throws -> HomepageSettings { try await get("/api/homepage") }

  public func makeHomepageKey() async throws -> String {
    nonisolated struct Made: Decodable { let key: String }

    return try await post("/api/homepage/key", as: Made.self).key
  }

  public func removeHomepageKey() async throws -> HomepageSettings { try await post("/api/homepage/key/remove") }
}
