import Foundation

public struct BeszelSettings: Decodable, Sendable, Hashable {
  public let url: String?
  public let tokenSet: Bool
  public let expiresAt: String?
  public let status: Status?
  public let connection: Connection

  public struct Status: Decodable, Sendable, Hashable {
    public let connected: Bool
    public let systems: Int?
    public let error: String?
  }
}

public struct BeszelUpdate: Encodable, Sendable {
  let url: String?
  let token: String?
  let remove: Bool?

  public static func connect(url: String, token: String?) -> BeszelUpdate {
    BeszelUpdate(url: url, token: token, remove: nil)
  }

  public static let disconnect = BeszelUpdate(url: nil, token: nil, remove: true)
}

extension VisorClient {
  public func beszel() async throws -> BeszelSettings { try await get("/api/beszel") }

  public func save(_ update: BeszelUpdate) async throws -> BeszelSettings { try await post("/api/beszel", update) }
}
