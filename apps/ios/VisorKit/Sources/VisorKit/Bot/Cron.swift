import Foundation

public struct Cron: Decodable, Sendable, Hashable, Identifiable {
  public let id: String
  public let name: String?
  public let enabled: Bool?
  public let summary: String?
  public let nextRunAt: String?
  public let prompt: String?
  public let timeZone: String?
  public let schedule: CronSchedule?
  public let runs: [CronRun]?
  public let stored: [String: JSONValue]

  enum CodingKeys: String, CodingKey {
    case id, name, enabled, summary, nextRunAt, prompt, timeZone, schedule, runs
  }

  public init(from decoder: any Decoder) throws {
    let container = try decoder.container(keyedBy: CodingKeys.self)

    id = try container.decode(String.self, forKey: .id)
    name = try container.decodeIfPresent(String.self, forKey: .name)
    enabled = try container.decodeIfPresent(Bool.self, forKey: .enabled)
    summary = try container.decodeIfPresent(String.self, forKey: .summary)
    nextRunAt = try container.decodeIfPresent(String.self, forKey: .nextRunAt)
    prompt = try container.decodeIfPresent(String.self, forKey: .prompt)
    timeZone = try container.decodeIfPresent(String.self, forKey: .timeZone)
    schedule = try container.decodeIfPresent(JSONValue.self, forKey: .schedule).flatMap(CronSchedule.init)
    runs = try? container.decodeIfPresent([CronRun].self, forKey: .runs)
    stored = try JSONValue(from: decoder).object ?? [:]
  }

  public var title: String { name ?? "Untitled cron" }
  public var isEnabled: Bool { enabled ?? false }
  public var nextRun: Date? { nextRunAt.flatMap(ISO8601.date) }
}

public struct CronRun: Decodable, Sendable, Hashable {
  public let at: String
  public let status: String
  public let chat: String?
  public let error: String?
  public let manual: Bool?

  public var failed: Bool { status == "failed" || status == "missed" }

  public var label: String {
    switch status {
    case "started": "Started"
    case "skipped": error == nil ? "Nothing to send" : "Skipped"
    case "missed": "Missed"
    case "failed": "Failed"
    default: status.capitalized
    }
  }
}

public struct DiscordStatus: Decodable, Sendable, Hashable {
  public let connected: Bool
  public let bot: String?
  public let home: Bool?
  public let error: String?
}

extension VisorClient {
  private static func cronPath(_ id: String, _ action: String) -> String { "/api/crons/\(escape(id))/\(action)" }

  public func runCron(_ id: String) async throws { try await send(Self.cronPath(id, "run")) }

  public func setCron(_ id: String, enabled: Bool) async throws {
    try await send(Self.cronPath(id, "enabled"), ["enabled": enabled])
  }

  public func saveCron(_ cron: Cron?, _ body: [String: JSONValue]) async throws {
    try await send(cron.map { Self.cronPath($0.id, "edit") } ?? "/api/crons", body)
  }

  public func deleteCron(_ cron: Cron) async throws { try await send(Self.cronPath(cron.id, "delete")) }

  public func upcomingRuns(_ schedule: CronSchedule, timeZone: String) async throws -> [Date] {
    let runs: [String] = try await post(
      "/api/crons/preview", ["schedule": schedule.json, "timeZone": JSONValue.string(timeZone)])

    return runs.compactMap(ISO8601.date)
  }
}
