import Foundation

public struct BotMark: Decodable, Sendable, Hashable {
  public enum State: String, OpenEnum, Sendable, Hashable, CaseIterable {
    case done, quiet, held, missed, failed, planned, unknown

    public init(unknown: String) { self = .unknown }

    public var label: String { Contract.shared.bot.marks.first { $0.id == self }?.label ?? "" }

    public static var ordered: [State] { Contract.shared.bot.marks.map(\.id) }
  }

  struct Words: Decodable, Sendable {
    let id: State
    let label: String
  }

  public let at: String
  public let state: State
  public let count: Int

  public static var slotMinutes: Int { Contract.shared.bot.slotMinutes }
}

public struct BotDay: Decodable, Sendable, Hashable {
  public struct Row: Decodable, Sendable, Hashable, Identifiable {
    public let id: String
    public let name: String
    public let marks: [BotMark]

    public var isHeartbeat: Bool { id == Contract.shared.bot.heartbeatRow }

    public var summary: String {
      let counts = BotMark.State.ordered.compactMap { state in
        let count = marks.count { $0.state == state }

        return count == 0 ? nil : "\(state.label.lowercased()) \(count)"
      }

      return "\(name): \(counts.joined(separator: ", "))"
    }
  }

  public let start: String
  public let end: String
  public let rows: [Row]

  public init(start: String, end: String, rows: [Row]) {
    self.start = start
    self.end = end
    self.rows = rows
  }

  public var states: [BotMark.State] {
    let shown = Set(rows.flatMap { $0.marks.map(\.state) })

    return BotMark.State.ordered.filter(shown.contains)
  }

  public var heartbeat: BotDay? {
    let beats = rows.filter(\.isHeartbeat)

    return beats.isEmpty ? nil : BotDay(start: start, end: end, rows: beats)
  }
}

public struct BotOverview: Decodable, Sendable, Hashable {
  public enum Kind: String, OpenEnum, Sendable, Hashable, CaseIterable {
    case heartbeat, cron, discord, voice, unknown

    public init(unknown: String) { self = .unknown }
  }

  public struct Event: Decodable, Sendable, Hashable, Identifiable {
    public let id: String
    public let kind: Kind
    public let title: String
    public let detail: String?
    public let at: String
    public let failed: Bool
    public let chat: String?
  }

  public struct Planned: Decodable, Sendable, Hashable, Identifiable {
    public let id: String
    public let kind: Kind
    public let title: String
    public let at: String
  }

  public let watch: String
  public let day: BotDay
  public let did: [Event]
  public let next: [Planned]
}

public enum BotService {
  public static let overview = Query<BotOverview>(
    QueryKey("bot"), every: Contract.shared.queryTiming.botOverview.every
  ) { client in
    do {
      return try await client.get("/api/bot")
    } catch let error as VisorError where error.status == 404 {
      throw VisorError(
        status: 404, message: "Visor on \(client.host) is older than this app. Update it to see its overview.")
    }
  }
}
