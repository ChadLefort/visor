import Foundation

/// A scheduled agent run, from the dashboard's `crons`. Only what the phone shows is read, so a new
/// field on the server never stops the dashboard decoding.
public struct Cron: Decodable, Sendable, Hashable, Identifiable {
  public let id: String
  public let name: String?
  public let enabled: Bool?
  /// When it runs, in the server's words.
  public let summary: String?
  public let nextRunAt: String?

  public var title: String { name ?? "Untitled cron" }
  public var isEnabled: Bool { enabled ?? false }
  public var nextRun: Date? { nextRunAt.flatMap(ISO8601.date) }
}

/// Discord as the dashboard reports it, once a bot token is saved.
public struct DiscordStatus: Decodable, Sendable, Hashable {
  public let connected: Bool
  public let bot: String?
  /// Whether a home channel is set, where crons and the heartbeat post.
  public let home: Bool?
  public let error: String?
}

extension VisorClient {
  private static func cronPath(_ id: String, _ action: String) -> String { "/api/crons/\(escape(id))/\(action)" }

  public func runCron(_ id: String) async throws { try await send(Self.cronPath(id, "run")) }

  public func setCron(_ id: String, enabled: Bool) async throws {
    try await send(Self.cronPath(id, "enabled"), ["enabled": enabled])
  }
}
