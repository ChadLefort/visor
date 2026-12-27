import Foundation

public enum HomepageKey {
  public static var about: String { Contract.shared.homepageKeyAbout }
}

extension VisorClient {
  public func makeHomepageKey() async throws -> String {
    nonisolated struct Made: Decodable { let key: String }

    return try await post("/api/homepage/key", as: Made.self).key
  }

  public func removeHomepageKey() async throws -> Connector.Settings { try await post("/api/homepage/key/remove") }
}
