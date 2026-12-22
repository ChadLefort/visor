import Foundation

/// What a run in the Live Activity is doing, as the server's pushes name it in `activityContent`
/// (`apps/app/src/server/push/activities.ts`). `reply` is a chat whose finished reply the owner
/// hasn't read, and `completed` and `done` (stopped or waiting) only show once the activity ends. It's
/// Encodable too, since ActivityKit needs the activity's content state Codable.
public enum ActivityStatus: OpenEnum, Encodable, Sendable, Hashable {
  case running, approval, blocked, question, reply, completed, done
  case other(String)

  public init(_ ticket: Ticket) { self.init(ticket.status, asking: ticket.question != nil) }

  public init(_ item: LinkedItem) { self.init(item.status, asking: item.question != nil) }

  public init(_ status: TicketStatus, asking: Bool) {
    switch status {
    case .running: self = .running
    case .approval: self = .approval
    case .blocked: self = .blocked
    case .completed: self = .completed
    default: self = asking ? .question : .done
    }
  }

  public init?(rawValue: String) {
    switch rawValue {
    case "running": self = .running
    case "approval": self = .approval
    case "blocked": self = .blocked
    case "question": self = .question
    case "reply": self = .reply
    case "completed": self = .completed
    case "done": self = .done
    default: return nil
    }
  }

  public init(unknown: String) { self = .other(unknown) }

  public var rawValue: String {
    switch self {
    case .running: "running"
    case .approval: "approval"
    case .blocked: "blocked"
    case .question: "question"
    case .reply: "reply"
    case .completed: "completed"
    case .done: "done"
    case .other(let raw): raw
    }
  }

  public var needsOwner: Bool { self == .approval || self == .blocked || self == .question }

  var finished: Bool { self == .completed || self == .done }
}

/// Mirrors `LiveActivityContent` (`packages/shared/src/notifications/push.ts`), built by
/// `apps/app/src/server/push/activities.ts` and verified against `activities.fixtures.json`.
public struct RunsActivity: Codable, Sendable, Hashable {
  public struct Run: Codable, Sendable, Hashable, Identifiable {
    public var key: String
    public var title: String
    public var stage: String
    public var stageId: String?
    public var stageIndex: Int
    public var stageCount: Int
    public var status: ActivityStatus
    /// Seconds since 1970, as the server's pushes send it. A `Date` would decode a pushed number as
    /// seconds since 2001.
    public var startedAt: TimeInterval
    /// True only for a chat, which has no stages: its stage is its status line, as "Working". Absent
    /// from a ticket's run and from an older server's pushes.
    public var chat: Bool?
    public var instance: Instance?
    public var mac: String?

    public struct Instance: Codable, Sendable, Hashable {
      public var url: String
      public var name: String

      public init(url: String, name: String) {
        self.url = url
        self.name = name
      }
    }

    public var id: String { instance.map { RunsActivity.linkedID($0.url, key) } ?? key }
    public var isChat: Bool { chat == true }

    // oxlint-disable-next-line visor/comments -- the key format the TypeScript side writes
    /// The Rex pane an agent's row stands for, read from its key, `rexPaneKey` in `packages/shared/src/rex/rex.ts`.
    public var pane: (session: String, block: String)? {
      guard key.hasPrefix("rex:") else { return nil }

      let ids = key.dropFirst(4)

      guard let split = ids.range(of: ":block:") else { return nil }

      return (String(ids[..<split.lowerBound]), "block:" + ids[split.upperBound...])
    }

    public var started: Date { Date(timeIntervalSince1970: startedAt) }
    public var progress: Double { Double(min(stageIndex + 1, stageCount)) / Double(max(stageCount, 1)) }

    public init(
      key: String, title: String, stage: String, stageId: String? = nil, stageIndex: Int, stageCount: Int,
      status: ActivityStatus, startedAt: TimeInterval, chat: Bool? = nil, instance: Instance? = nil,
      mac: String? = nil
    ) {
      self.key = key
      self.title = title
      self.stage = stage
      self.stageId = stageId
      self.stageIndex = stageIndex
      self.stageCount = stageCount
      self.status = status
      self.startedAt = startedAt
      self.chat = chat
      self.instance = instance
      self.mac = mac
    }
  }

  public var runs: [Run]
  public var running: Int
  public var needs: Int
  public var detail: String

  public init(runs: [Run], running: Int, needs: Int, detail: String) {
    self.runs = runs
    self.running = running
    self.needs = needs
    self.detail = detail
  }

  public static var dismissAfter: TimeInterval { TimeInterval(Contract.shared.liveActivity.dismissS) }

  public static var maxRuns: Int { limits.runs }
  static var limits: LiveActivityRules.Limits { Contract.shared.liveActivity.limits }

  public var more: Int { max(running + needs - runs.count, 0) }

  public var lead: Run? { runs.first { $0.status.needsOwner } ?? runs.first }

  public var progress: Double { runs.isEmpty ? 0 : runs.map(\.progress).reduce(0, +) / Double(runs.count) }

  static func linkedID(_ url: String, _ key: String) -> String { "\(url) \(key)" }

  public static func of(
    _ conversations: [Ticket], linked: [LinkedNow], agents: [AgentPaneActivity], previous: RunsActivity?, now: Date,
    startedAt: (String) -> TimeInterval
  ) -> RunsActivity? {
    let before = Dictionary((previous?.runs ?? []).map { ($0.id, $0) }) { first, _ in first }
    let rows = entries(conversations, linked: linked, agents: agents, now: now).map { entry in
      var run = entry.run

      run.startedAt = before[run.id]?.startedAt ?? startedAt(run.id)

      return (detail: entry.detail, run: run)
    }
    let byStart: ((detail: String, run: Run), (detail: String, run: Run)) -> Bool = { a, b in
      a.run.startedAt != b.run.startedAt ? a.run.startedAt < b.run.startedAt : a.run.id < b.run.id
    }
    let running = rows.filter { $0.run.status == .running }.sorted(by: byStart)
    let waiting = rows.filter { before[$0.run.id] != nil && ($0.run.status.needsOwner || $0.run.status == .reply) }
      .sorted(by: byStart)

    guard let lead = waiting.first(where: { $0.run.status.needsOwner }) ?? running.first ?? waiting.first else {
      return nil
    }

    let room = maxRuns - min(waiting.count, maxRuns)

    return RunsActivity(
      runs: (running.prefix(room) + waiting.prefix(maxRuns)).map(\.run),
      running: running.count,
      needs: waiting.count,
      detail: lead.detail)
  }

  private struct Standing {
    let status: ActivityStatus
    let line: String?
    let detail: String?
  }

  public static func ended(
    _ previous: RunsActivity?, _ conversations: [Ticket], linked: [LinkedNow], agents: [AgentPaneActivity]
  ) -> RunsActivity {
    let here = conversations.map { ticket in
      (
        ticket.key,
        Standing(
          status: ActivityStatus(ticket), line: clip(ticket.statusLine, limits.stage), detail: ticket.activityDetail)
      )
    }
    let there = linked.flatMap { other in
      other.items.map { item in
        (
          linkedID(other.instance.url, item.key),
          Standing(status: ActivityStatus(item), line: item.activity?.stage, detail: item.activity?.detail)
        )
      }
    }
    let panes = agents.map { ($0.key, Standing(status: $0.status, line: $0.stage, detail: $0.detail)) }
    let standings = Dictionary(here + there + panes) { first, _ in first }
    let runs = (previous?.runs ?? []).compactMap { run -> Run? in
      var ended = run
      let standing = standings[run.id]

      ended.status = standing?.status ?? .done

      guard run.isChat else { return ended }

      guard let standing, !ended.status.finished else { return nil }

      // Its stage is what it was doing, which would still say "Working".
      ended.stage = standing.line ?? run.stage

      return ended
    }

    return RunsActivity(
      runs: runs, running: 0, needs: 0, detail: runs.first.flatMap { standings[$0.id]?.detail } ?? "Done")
  }

  private static func entries(
    _ conversations: [Ticket], linked: [LinkedNow], agents: [AgentPaneActivity], now: Date
  ) -> [(detail: String, run: Run)] {
    let here = conversations.filter { shows($0, now: now) }.map { ($0.activityDetail, run($0, startedAt: 0)) }
    let there = linked.flatMap { other in
      other.items.compactMap { item in
        item.activity.map { ($0.detail, run(item.key, $0, on: other.instance)) }
      }
    }
    let panes = agents.map { agent in
      (
        agent.detail,
        Run(
          key: agent.key, title: agent.title, stage: agent.stage, stageIndex: 0, stageCount: 1, status: agent.status,
          startedAt: 0, chat: true)
      )
    }

    return here + there + panes
  }

  static func run(_ key: String, _ activity: LinkedActivity, on member: LinkMember) -> Run {
    Run(
      key: key, title: activity.title, stage: activity.stage, stageId: activity.stageId,
      stageIndex: activity.stageIndex, stageCount: activity.stageCount, status: activity.status, startedAt: 0,
      chat: activity.chat, instance: Run.Instance(url: member.url, name: clip(member.name, limits.instance)))
  }

  // A split's runs show under the conversation that started them.
  private static func shows(_ ticket: Ticket, now: Date) -> Bool {
    let snoozed = ticket.snoozedUntil.flatMap(ISO8601.date).map { $0 > now } ?? false
    let inBackground = ticket.isChat && ticket.origin.map(Contract.shared.liveActivity.hiddenOrigins.contains) == true

    return !inBackground && ticket.runOf == nil && !ticket.isArchived && !snoozed
  }

  static func run(_ ticket: Ticket, startedAt: TimeInterval) -> Run {
    if ticket.isChat {
      return Run(
        key: ticket.key, title: clip(ticket.summary, limits.title), stage: clip(ticket.activityLine, limits.stage),
        stageIndex: 0, stageCount: 1, status: ticket.unreadReply ? .reply : ActivityStatus(ticket),
        startedAt: startedAt, chat: true)
    }

    return Run(
      key: ticket.key,
      title: clip(ticket.summary, limits.title),
      stage: clip(ticket.stageName, limits.stage),
      stageId: ticket.stage,
      stageIndex: ticket.stageIndex ?? 0,
      stageCount: max(ticket.stages.count, 1),
      status: ActivityStatus(ticket),
      startedAt: startedAt)
  }

  static func clip(_ text: String, _ max: Int) -> String {
    text.count > max ? text.prefix(max - 1) + "…" : text
  }
}

extension Ticket {
  public var activityDetail: String {
    let detail = blocker ?? question ?? (status == .approval ? results.last?.summary : nil) ?? activityLine

    return RunsActivity.clip(detail, RunsActivity.limits.detail)
  }

  var unreadReply: Bool { isChat && ActivityStatus(self).finished && unseenCompletion == true }

  var activityLine: String { unreadReply ? "New reply" : statusLine }
}

public struct AgentPaneActivity: Decodable, Sendable, Hashable {
  public let key: String
  public let title: String
  public let stage: String
  public let status: ActivityStatus
  public let detail: String
}

public struct LinkedActivity: Decodable, Sendable, Hashable {
  public let title: String
  public let stage: String
  public let stageId: String?
  public let stageIndex: Int
  public let stageCount: Int
  public let status: ActivityStatus
  public let chat: Bool?
  public let detail: String
}

struct LiveActivityRules: Decodable, Sendable {
  struct Limits: Decodable, Sendable {
    let runs: Int
    let title: Int
    let stage: Int
    let detail: Int
    let instance: Int
  }

  let dismissS: Int
  let limits: Limits
  let hiddenOrigins: [String]
}
