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

  /// A conversation in `status`, `asking` when it has a question for the owner.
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

  /// It waits on the owner.
  public var needsOwner: Bool { self == .approval || self == .blocked || self == .question }

  var finished: Bool { self == .completed || self == .done }
}

/// The one Live Activity the phone shows for every run, as the server's pushes send it
/// (`ActivityContent` in `apps/app/src/server/push/activities.ts`, with the cases both run in
/// `activities.fixtures.json`): the runs it has room for, how many run and wait on the owner in all,
/// and what the lead run is doing or needs.
public struct RunsActivity: Codable, Sendable, Hashable {
  public struct Run: Codable, Sendable, Hashable, Identifiable {
    /// The conversation's key, which a person reads for a ticket but not for a chat's generated one.
    public var key: String
    public var title: String
    public var stage: String
    public var stageIndex: Int
    public var stageCount: Int
    public var status: ActivityStatus
    /// Seconds since 1970, as the server's pushes send it. A `Date` would decode a pushed number as
    /// seconds since 2001.
    public var startedAt: TimeInterval
    /// True only for a chat, which has no stages: its stage is its status line, as "Working". Absent
    /// from a ticket's run and from an older server's pushes.
    public var chat: Bool?

    public var id: String { key }
    public var isChat: Bool { chat == true }
    public var started: Date { Date(timeIntervalSince1970: startedAt) }
    /// How far through its stages, counting the one it's in, for its ring.
    public var progress: Double { Double(min(stageIndex + 1, stageCount)) / Double(max(stageCount, 1)) }

    public init(
      key: String, title: String, stage: String, stageIndex: Int, stageCount: Int, status: ActivityStatus,
      startedAt: TimeInterval, chat: Bool? = nil
    ) {
      self.key = key
      self.title = title
      self.stage = stage
      self.stageIndex = stageIndex
      self.stageCount = stageCount
      self.status = status
      self.startedAt = startedAt
      self.chat = chat
    }
  }

  public var runs: [Run]
  /// Every run running and every one waiting on the owner, though `runs` holds at most `maxRuns`.
  public var running: Int
  public var needs: Int
  public var detail: String

  public init(runs: [Run], running: Int, needs: Int, detail: String) {
    self.runs = runs
    self.running = running
    self.needs = needs
    self.detail = detail
  }

  /// How long an ended one stays on the Lock Screen, as the server ends it.
  public static var dismissAfter: TimeInterval { TimeInterval(Contract.shared.liveActivity.dismissS) }

  /// The rows the island and the Lock Screen have room for.
  public static var maxRuns: Int { limits.runs }
  static var limits: LiveActivityRules.Limits { Contract.shared.liveActivity.limits }

  /// The runs it has no row for: `running` and `needs` count every run, `runs` only those that fit.
  public var more: Int { max(running + needs - runs.count, 0) }

  /// The run the island turns to.
  public var lead: Run? { runs.first { $0.status.needsOwner } ?? runs.first }

  /// How far the runs are through their stages together, for the one ring the island shows.
  public var progress: Double { runs.isEmpty ? 0 : runs.map(\.progress).reduce(0, +) / Double(runs.count) }

  /// The activity's content: the tickets and chats running, then those it showed that now wait on
  /// the owner, each group in the order it began, those waiting keeping their rows first when there
  /// are more than it has room for. None when there's nothing left to show, which ends it.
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
    // An unread reply waits for the owner to open it, though quietly, so it never leads.
    let waiting = rows.filter { before[$0.run.key] != nil && ($0.run.status.needsOwner || $0.run.status == .reply) }
      .sorted(by: byStart)

    guard let lead = waiting.first(where: { $0.run.status.needsOwner }) ?? running.first ?? waiting.first else {
      return nil
    }

    let room = maxRuns - min(waiting.count, maxRuns)

    return RunsActivity(
      runs: (running.prefix(room) + waiting.prefix(maxRuns)).map(\.run),
      running: running.count,
      needs: waiting.count,
      detail: lead.ticket.activityDetail)
  }

  /// The last content of an activity that ends: the runs it showed, each as it ended. A chat whose
  /// reply was read has nothing left to show, so it goes, and one with only those goes at once.
  public static func ended(_ previous: RunsActivity?, _ conversations: [Ticket]) -> RunsActivity {
    let byKey = Dictionary(conversations.map { ($0.key, $0) }) { first, _ in first }
    let runs = (previous?.runs ?? []).compactMap { run -> Run? in
      var ended = run
      let ticket = byKey[run.key]

      ended.status = ticket.map(ActivityStatus.init) ?? .done

      guard run.isChat else { return ended }

      guard let ticket, !ended.status.finished else { return nil }

      // Its stage is what it was doing, which would still say "Working".
      ended.stage = clip(ticket.statusLine, limits.stage)

      return ended
    }

    return RunsActivity(
      runs: runs, running: 0, needs: 0, detail: runs.first.flatMap { byKey[$0.key] }?.activityDetail ?? "Done")
  }

  // A split's runs show under the conversation that started them.
  private static func shows(_ ticket: Ticket, now: Date) -> Bool {
    let snoozed = ticket.snoozedUntil.flatMap(ISO8601.date).map { $0 > now } ?? false
    let inBackground = ticket.isChat && ticket.origin.map(Contract.shared.liveActivity.hiddenOrigins.contains) == true

    return !inBackground && ticket.runOf == nil && !ticket.isArchived && !snoozed
  }

  private static func run(_ ticket: Ticket, startedAt: TimeInterval) -> Run {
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
    let detail = blocker ?? question ?? (status == .approval ? results.last?.summary : nil) ?? activityLine

    return RunsActivity.clip(detail, RunsActivity.limits.detail)
  }

  /// A chat whose reply the owner hasn't opened yet, which the Live Activity keeps until they do.
  var unreadReply: Bool { isChat && ActivityStatus(self).finished && unseenCompletion == true }

  /// Its line in the Live Activity, where an unread reply says so rather than that it waits.
  var activityLine: String { unreadReply ? "New reply" : statusLine }
}

/// How long an ended activity stays, what it has room for, and the chat origins it never shows, as
/// the server's `activities.ts` builds it.
struct LiveActivityRules: Decodable, Sendable {
  struct Limits: Decodable, Sendable {
    let runs: Int
    let title: Int
    let stage: Int
    let detail: Int
  }

  let dismissS: Int
  let limits: Limits
  let hiddenOrigins: [String]
}
