import Foundation

/// What a run in the Live Activity is doing, as the server's pushes name it in `activityContent`
/// (`apps/app/src/server/push/activities.ts`). `done` only shows once the activity ends. It's
/// Encodable too, since ActivityKit needs the activity's content state Codable.
public enum ActivityStatus: OpenEnum, Encodable, Sendable, Hashable {
  case running, approval, blocked, question, done
  case other(String)

  public init(_ ticket: Ticket) {
    switch ticket.status {
    case .running: self = .running
    case .approval: self = .approval
    case .blocked: self = .blocked
    default: self = ticket.question != nil ? .question : .done
    }
  }

  public init?(rawValue: String) {
    switch rawValue {
    case "running": self = .running
    case "approval": self = .approval
    case "blocked": self = .blocked
    case "question": self = .question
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
    case .done: "done"
    case .other(let raw): raw
    }
  }

  /// It waits on the owner: an approval, a blocker or a question.
  public var needsOwner: Bool { self == .approval || self == .blocked || self == .question }
}

/// The one Live Activity the phone shows for every run, as the server's pushes send it
/// (`ActivityContent` in `apps/app/src/server/push/activities.ts`, with the cases both run in
/// `activities.fixtures.json`): the runs it has room for, how many run and wait on the owner in all,
/// and what the lead run is doing or needs.
public struct RunsActivity: Codable, Sendable, Hashable {
  public struct Run: Codable, Sendable, Hashable, Identifiable {
    /// The ticket's key, which a person reads too, since only tickets show.
    public var key: String
    public var title: String
    public var stage: String
    public var stageIndex: Int
    public var stageCount: Int
    public var status: ActivityStatus
    /// Seconds since 1970, as the server's pushes send it. A `Date` would decode a pushed number as
    /// seconds since 2001.
    public var startedAt: TimeInterval

    public var id: String { key }
    public var started: Date { Date(timeIntervalSince1970: startedAt) }
    /// How far through its stages, counting the one it's in, for its ring.
    public var progress: Double { Double(min(stageIndex + 1, stageCount)) / Double(max(stageCount, 1)) }

    public init(
      key: String, title: String, stage: String, stageIndex: Int, stageCount: Int, status: ActivityStatus,
      startedAt: TimeInterval
    ) {
      self.key = key
      self.title = title
      self.stage = stage
      self.stageIndex = stageIndex
      self.stageCount = stageCount
      self.status = status
      self.startedAt = startedAt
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

  /// The rows the island and the Lock Screen have room for.
  public static let maxRuns = 3
  static let titleMax = 80
  static let stageMax = 40
  static let detailMax = 200

  /// The run the island turns to: the first waiting on the owner, or else the first.
  public var lead: Run? { runs.first { $0.status.needsOwner } ?? runs.first }

  /// How far the runs are through their stages together, for the one ring the island shows.
  public var progress: Double { runs.isEmpty ? 0 : runs.map(\.progress).reduce(0, +) / Double(runs.count) }

  /// The activity's content: the tickets running, then those it showed that now wait on the owner,
  /// each group in the order it began, those waiting keeping their rows first when there are more
  /// than it has room for. None when there's nothing left to show, which ends it.
  public static func of(
    _ conversations: [Ticket], previous: RunsActivity?, now: Date, startedAt: (String) -> TimeInterval
  ) -> RunsActivity? {
    let before = Dictionary((previous?.runs ?? []).map { ($0.key, $0) }) { first, _ in first }
    let rows = conversations.filter { shows($0, now: now) }.map { ticket in
      (ticket: ticket, run: run(ticket, startedAt: before[ticket.key]?.startedAt ?? startedAt(ticket.key)))
    }
    let byStart: ((ticket: Ticket, run: Run), (ticket: Ticket, run: Run)) -> Bool = { a, b in
      a.run.startedAt != b.run.startedAt ? a.run.startedAt < b.run.startedAt : a.run.key < b.run.key
    }
    let running = rows.filter { $0.run.status == .running }.sorted(by: byStart)
    let waiting = rows.filter { before[$0.run.key] != nil && $0.run.status.needsOwner }.sorted(by: byStart)

    guard let lead = waiting.first ?? running.first else { return nil }

    let room = maxRuns - min(waiting.count, maxRuns)

    return RunsActivity(
      runs: (running.prefix(room) + waiting.prefix(maxRuns)).map(\.run),
      running: running.count,
      needs: waiting.count,
      detail: lead.ticket.activityDetail)
  }

  /// The last content of an activity that ends: the runs it showed, each as it ended.
  public static func ended(_ previous: RunsActivity?, _ conversations: [Ticket]) -> RunsActivity {
    let byKey = Dictionary(conversations.map { ($0.key, $0) }) { first, _ in first }
    let runs = (previous?.runs ?? []).map { run in
      var ended = run

      ended.status = byKey[run.key].map(ActivityStatus.init) ?? .done

      return ended
    }

    return RunsActivity(
      runs: runs, running: 0, needs: 0, detail: runs.first.flatMap { byKey[$0.key] }?.activityDetail ?? "Done")
  }

  // Only tickets show, since a chat runs for every turn, a cron's and the heartbeat's too.
  private static func shows(_ ticket: Ticket, now: Date) -> Bool {
    let snoozed = ticket.snoozedUntil.flatMap(ISO8601.date).map { $0 > now } ?? false

    return !ticket.isChat && ticket.runOf == nil && !ticket.isArchived && !snoozed
  }

  private static func run(_ ticket: Ticket, startedAt: TimeInterval) -> Run {
    Run(
      key: ticket.key,
      title: clip(ticket.summary, titleMax),
      stage: clip(ticket.stageName, stageMax),
      stageIndex: ticket.stageIndex ?? 0,
      stageCount: max(ticket.stages.count, 1),
      status: ActivityStatus(ticket),
      startedAt: startedAt)
  }

  /// Clipped as the server's `clip` does, so both send the same.
  static func clip(_ text: String, _ max: Int) -> String {
    text.count > max ? text.prefix(max - 1) + "…" : text
  }
}

extension Ticket {
  /// What the Live Activity says under its lead run: what it needs from the owner, or what it's
  /// doing. An approval says what its last stage found.
  public var activityDetail: String {
    let detail = blocker ?? question ?? (status == .approval ? results.last?.summary : nil) ?? statusLine

    return RunsActivity.clip(detail, RunsActivity.detailMax)
  }
}
