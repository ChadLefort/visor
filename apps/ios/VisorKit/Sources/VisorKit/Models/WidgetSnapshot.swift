import Foundation

/// What the widgets and controls show, written to the app group whenever Needs you or the dashboard
/// changes. One owner shared by the app, widget extension, and tests.
public struct WidgetSnapshot: Codable, Equatable, Hashable, Sendable {
  public struct Need: Identifiable, Codable, Equatable, Hashable, Sendable {
    public struct Reply: Identifiable, Codable, Equatable, Hashable, Sendable {
      public let id: String
      public let label: String
      public let answer: String

      public init(id: String, label: String, answer: String) {
        self.id = id
        self.label = label
        self.answer = answer
      }
    }

    public let id: String
    public let conversation: String?
    public let title: String
    public let detail: String
    public let kind: NeedKind
    public let link: DeepLink?
    /// The stage its Approve starts, when it waits on one.
    public let approvalStage: String?
    public let replies: [Reply]

    public var canAnswer: Bool { conversation != nil && (kind == .question || kind == .blocked) }
    public var destination: DeepLink { link ?? .needs }

    public init(
      id: String,
      conversation: String? = nil,
      title: String,
      detail: String,
      kind: NeedKind,
      link: DeepLink? = nil,
      approvalStage: String? = nil,
      replies: [Reply] = []
    ) {
      self.id = id
      self.conversation = conversation
      self.title = title
      self.detail = detail
      self.kind = kind
      self.link = link
      self.approvalStage = approvalStage
      self.replies = replies
    }
  }

  public struct Running: Identifiable, Codable, Equatable, Hashable, Sendable {
    public let run: RunsActivity.Run
    public let detail: String

    public var id: String { run.id }
    public var key: String { run.key }

    public init(run: RunsActivity.Run, detail: String) {
      self.run = run
      self.detail = detail
    }
  }

  public static let maxNeeds = 6
  public static let maxRunning = 3

  public var needs: [Need]
  public var needCount: Int
  public var running: [Running]
  public var runningCount: Int

  public init(needs: [Need], needCount: Int, running: [Running], runningCount: Int? = nil) {
    self.needs = needs
    self.needCount = needCount
    self.running = running
    self.runningCount = runningCount ?? running.count
  }

  public static let empty = WidgetSnapshot(needs: [], needCount: 0, running: [], runningCount: 0)

  public static func from(
    needs: Needs?, dashboard: Dashboard?, previous: WidgetSnapshot? = nil, now: Date = .now
  ) -> WidgetSnapshot {
    let resolvedNeeds = needs.map { $0.rows.prefix(maxNeeds).map(need) } ?? previous?.needs ?? []
    let resolvedNeedCount = needs?.rows.count ?? previous?.needCount ?? 0

    let resolvedRunning: [Running]
    let resolvedRunningCount: Int

    if let dashboard {
      let previousStart = Dictionary(
        (previous?.running ?? []).map { ($0.run.key, $0.run.startedAt) },
        uniquingKeysWith: { first, _ in first }
      )
      let allRunning = dashboard.running

      resolvedRunning = allRunning.prefix(maxRunning).map { ticket in
        Running(
          run: RunsActivity.run(ticket, startedAt: previousStart[ticket.key] ?? now.timeIntervalSince1970),
          detail: ticket.activityDetail
        )
      }
      resolvedRunningCount = allRunning.count
    } else {
      resolvedRunning = previous?.running ?? []
      resolvedRunningCount = previous?.runningCount ?? 0
    }

    return WidgetSnapshot(
      needs: resolvedNeeds,
      needCount: resolvedNeedCount,
      running: resolvedRunning,
      runningCount: resolvedRunningCount
    )
  }

  public static func fetch(
    using client: VisorClient, previous: WidgetSnapshot? = nil, now: Date = .now
  ) async -> (snapshot: WidgetSnapshot?, dashboard: Dashboard?) {
    async let needs = try? client.needs()
    async let dashboard = try? client.dashboard()
    let (latestNeeds, latestDashboard) = await (needs, dashboard)

    guard latestNeeds != nil || latestDashboard != nil else { return (nil, nil) }

    return (from(needs: latestNeeds, dashboard: latestDashboard, previous: previous, now: now), latestDashboard)
  }

  private static func need(_ row: NeedRow) -> Need {
    let replies: [Need.Reply] =
      row.conversation == nil
      ? []
      : row.actions.compactMap { action in
        guard action.isReply, let answer = action.answer else { return nil }

        return Need.Reply(id: action.id, label: action.label, answer: answer)
      }

    return Need(
      id: row.id,
      conversation: row.conversation,
      title: row.title,
      detail: row.subtitle,
      kind: row.need,
      link: row.localLink,
      approvalStage: row.conversation != nil ? row.approval?.stage : nil,
      replies: replies
    )
  }

  public static var preview: WidgetSnapshot { preview(now: .now) }

  /// Sample rows for the widget gallery, previews, and snapshot tests.
  public static func preview(now: Date) -> WidgetSnapshot {
    WidgetSnapshot(
      needs: [
        Need(
          id: "TEST-428",
          conversation: "TEST-428",
          title: "Fix the login redirect loop",
          detail: "TEST-428 · Research completed",
          kind: .approval,
          link: .chat("TEST-428"),
          approvalStage: "branch"
        ),
        Need(
          id: "chat-7f3a",
          conversation: "chat-7f3a",
          title: "Draft a short changelog entry",
          detail: "How should I group the entries?",
          kind: .question,
          link: .chat("chat-7f3a"),
          replies: [
            Need.Reply(id: "reply:0", label: "By area", answer: "Group them by area."),
            Need.Reply(id: "reply:1", label: "Flat list", answer: "Keep a flat list."),
          ]
        ),
        Need(
          id: "TEST-431",
          conversation: "TEST-431",
          title: "Add a greeting banner",
          detail: "TEST-431 · Blocked in Validate",
          kind: .blocked,
          link: .chat("TEST-431")
        ),
      ],
      needCount: 3,
      running: [
        Running(
          run: RunsActivity.Run(
            key: "TEST-430",
            title: "Cake dispenser timeout",
            stage: "Implement",
            stageIndex: 3,
            stageCount: 8,
            status: .running,
            startedAt: now.timeIntervalSince1970 - 724
          ),
          detail: "Running bun test src/dispenser"
        )
      ],
      runningCount: 1
    )
  }
}
