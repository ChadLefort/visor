import Foundation

public struct DiscordSettings: Decodable, Sendable, Hashable {
  public struct Status: Decodable, Sendable, Hashable {
    public let connected: Bool
    public let bot: String?
    public let home: Bool
    public let error: String?
  }

  public let tokenSet: Bool
  public let homeChannel: String?
  public let status: Status?
  public let connection: Connection
}

extension VisorClient {
  public func discord() async throws -> DiscordSettings { try await get("/api/discord") }
}
