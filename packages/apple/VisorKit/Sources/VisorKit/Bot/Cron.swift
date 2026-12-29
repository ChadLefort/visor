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

  public func scheduleText(in here: TimeZone = .current) -> String {
    let text = summary ?? ""

    guard let timeZone, timeZone != here.identifier else { return text }

    return "\(text) (\(timeZone.replacing("_", with: " ")))"
  }

  public var notes: [CronNote] {
    let project = stored["project"]?.string.map { CronNote(kind: .project, text: ProjectGroups.repositoryName($0)) }
    let script = stored["script"]?.string.map { CronNote(kind: .script, text: $0) }

    let discord =
      stored["discord"]?.bool == true
      ? stored["discordDm"]?.bool == true ? CronNote(kind: .discord, text: "DMs you on Discord") : .postsToDiscord
      : nil

    let vm = stored["inVm"]?.bool == true ? CronNote.runsInVm : nil

    return [project, script, discord, vm].compactMap { $0 }
  }
}

public struct CronNote: Sendable, Hashable {
  public enum Kind: Sendable { case project, script, discord, vm }

  public static let postsToDiscord = CronNote(kind: .discord, text: "Posts to Discord")
  public static let runsInVm = CronNote(kind: .vm, text: VmWords.shared.cron.note)

  public let kind: Kind
  public let text: String
}

public struct CronRun: Decodable, Sendable, Hashable {
  public let at: String
  public let status: String
  public let chat: String?
  public let error: String?
  public let manual: Bool?

  private var skippedWithReason: Bool { status == "skipped" && error?.isEmpty == false }

  public var failed: Bool { status == "failed" || status == "missed" || skippedWithReason }

  public var label: String {
    let crons = Contract.shared.crons

    return skippedWithReason ? crons.skippedWithReason : crons.runLabels[status] ?? status.capitalized
  }

  public var mark: BotMark.State {
    skippedWithReason ? .failed : Contract.shared.crons.runMarks[status] ?? .unknown
  }
}

extension VisorClient {
  private static func cronPath(_ id: String, _ action: String) -> String { "/api/crons/\(escape(id))/\(action)" }

  public func runCron(_ cron: Cron) async throws -> CronRun? {
    let script = (cron.stored["scriptTimeoutMinutes"]?.number ?? Double(CronDraft.defaultScriptMinutes)) * 60
    let vm = cron.stored["inVm"]?.bool == true ? Contract.shared.vms.limitsMs.rebuild / 1000 : 0
    let ran: Cron = try await post(Self.cronPath(cron.id, "run"), timeout: script + vm + 60)

    return ran.runs?.first
  }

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
