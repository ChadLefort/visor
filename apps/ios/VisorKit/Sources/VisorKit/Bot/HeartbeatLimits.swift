import Foundation

public struct HeartbeatLimits: Decodable, Sendable {
  public struct Source: Decodable, Sendable {
    public let id: String
    public let label: String
  }

  public struct Defaults: Decodable, Sendable {
    public let every: Int
    public let quiet: Int
  }

  public let every: [Int]
  public let quiet: [Int]
  public let windows: Int
  public let instructions: Int
  public let sources: [Source]
  public let outcomes: [String: String]
  public let defaults: Defaults

  public static var server: HeartbeatLimits { Contract.shared.heartbeat }
}
