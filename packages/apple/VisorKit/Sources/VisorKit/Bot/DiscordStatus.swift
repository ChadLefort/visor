public struct DiscordStatus: Decodable, Sendable, Hashable {
  public let connected: Bool
  public let bot: String?
  public let home: Bool
  public let error: String?
}
