import Foundation

public struct HeartbeatLimits: Decodable, Sendable {
  public struct Source: Decodable, Sendable {
    public let id: String
    public let label: String
  }

  public struct Defaults: Decodable, Sendable {
    public struct Window: Decodable, Sendable {
      public let start: String
      public let end: String
    }

    public let every: Int
    public let quiet: Int
    public let window: Window
  }

  public let every: [Int]
  public let quiet: [Int]
  public let windows: Int
  public let instructions: Int
  public let sources: [Source]
  public let outcomes: [String: String]
  let marks: [String: BotMark.State]
  public let defaults: Defaults

  public static var server: HeartbeatLimits { Contract.shared.heartbeat }
}
