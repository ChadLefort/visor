import Foundation

/// Someone on a Jira issue. Their photo is an https address the server fetches through
/// `/api/jira/avatar`, since the phone can't sign in to Jira itself.
public struct JiraPerson: Decodable, Sendable, Hashable, Identifiable {
  public let accountId: String
  public let name: String
  public let avatar: String?

  public var id: String { accountId }

  public init(accountId: String, name: String, avatar: String? = nil) {
    self.accountId = accountId
    self.name = name
    self.avatar = avatar
  }
}

/// An issue as the board and search list it, from `/api/jira/issues/board`.
public struct JiraIssue: Decodable, Sendable, Hashable, Identifiable {
  public struct Parent: Decodable, Sendable, Hashable {
    public let key: String
    public let summary: String
    public let status: String?
    public let type: String?
  }

  public struct Progress: Decodable, Sendable, Hashable {
    public let done: Int
    public let total: Int
  }

  public let key: String
  public let summary: String
  public private(set) var status: String
  /// Jira's id for the status, which a rename leaves alone.
  public private(set) var statusId: String?
  /// Jira's own grouping: `new`, `indeterminate` or `done`.
  public private(set) var statusCategory: String?
  public let type: String
  public let priority: String
  public let assignee: JiraPerson?
  public let updated: String
  public let url: String?
  /// Assigned to the owner.
  public let mine: Bool?
  /// The issue a sub-task belongs to.
  public let parent: Parent?
  public let subtaskCount: Progress?

  public var id: String { key }
  public var updatedDate: Date { ISO8601.date(updated) ?? .distantPast }

  /// The issue as it shows while a move to `status` is on its way to Jira: by the new status's name,
  /// as the web's card does, since its id isn't known until Jira answers.
  public func moved(to status: String, category: String?) -> JiraIssue {
    var next = self

    next.status = status
    next.statusId = nil
    next.statusCategory = category

    return next
  }
}

/// A comment, in Markdown the server converted from Jira's document format.
public struct JiraComment: Decodable, Sendable, Hashable, Identifiable {
  public let id: String
  public let author: JiraPerson?
  public let body: String
  public let created: String
}

/// An issue on its own page, from `/api/jira/issues/:key`: what the board shows and its description,
/// people, sub-tasks and comments.
public struct JiraIssueDetail: Decodable, Sendable, Hashable {
  public struct Subtask: Decodable, Sendable, Hashable, Identifiable {
    public let key: String
    public let summary: String
    public let status: String
    public let statusCategory: String?
    public let type: String?

    public var id: String { key }
  }

  public let issue: JiraIssue
  /// The owner's account, for Assign to me.
  public let viewer: String
  /// Markdown converted from the issue's Atlassian document.
  public let description: String
  public let reporter: JiraPerson?
  public let created: String?
  public let labels: [String]
  public let subtasks: [Subtask]
  public let comments: [JiraComment]

  private enum CodingKeys: String, CodingKey {
    case viewer, description, reporter, created, labels, subtasks, comments
  }

  // The issue's own fields sit beside the rest, as the server spreads them.
  public init(from decoder: any Decoder) throws {
    let container = try decoder.container(keyedBy: CodingKeys.self)

    issue = try JiraIssue(from: decoder)
    viewer = try container.decode(String.self, forKey: .viewer)
    description = try container.decode(String.self, forKey: .description)
    reporter = try container.decodeIfPresent(JiraPerson.self, forKey: .reporter)
    created = try container.decodeIfPresent(String.self, forKey: .created)
    labels = try container.decode([String].self, forKey: .labels)
    subtasks = try container.decode([Subtask].self, forKey: .subtasks)
    comments = try container.decode([JiraComment].self, forKey: .comments)
  }
}

/// A status the issue can move to, through its workflow's transition.
public struct JiraTransition: Decodable, Sendable, Hashable, Identifiable {
  public let id: String
  public let name: String
  public let status: String
  public let statusCategory: String?
}

/// What dropping an issue on a board column does.
public enum JiraDrop: Sendable, Hashable {
  /// Nothing: it's the issue's own column, with no other status to go to.
  case stays
  /// The one transition into the column.
  case move(JiraTransition)
  /// Several of the column's statuses are reachable, so the owner picks one.
  case choose([JiraTransition])
  /// No transition from the issue's status leads into the column.
  case unreachable
}

/// A board Visor works from, as Settings keeps it: its columns in order, and each status's stage by
/// Jira's status id. A status mapped to `ignore` is off the board.
public struct JiraBoard: Decodable, Sendable, Hashable {
  public struct Status: Decodable, Sendable, Hashable {
    public let id: String
    public let name: String
  }

  public struct Column: Decodable, Sendable, Hashable {
    public let name: String
    public let statuses: [Status]
  }

  /// A status the board shows, with its column and the stage it stands for, if any.
  public struct Lane: Sendable, Hashable {
    public let id: String
    public let name: String
    public let column: String
    public let stage: String?
  }

  /// Jira's id for the board; the built-in board has none.
  public let id: Int?
  public let name: String
  public let columns: [Column]
  public let stages: [String: String]
  /// The column Jira keeps as the board's backlog, when it says it has one.
  public let backlog: String?

  /// The statuses the board shows, in board order.
  public var lanes: [Lane] {
    columns.flatMap { column in
      column.statuses.compactMap { status in
        let stage = stages[status.id]

        return stage == "ignore" ? nil : Lane(id: status.id, name: status.name, column: column.name, stage: stage)
      }
    }
  }

  /// The columns the board shows, each with its lanes; one whose statuses are all ignored is left out.
  public var shownColumns: [(name: String, lanes: [Lane])] {
    let lanes = lanes

    return columns.compactMap { column in
      let held = lanes.filter { $0.column == column.name }

      return held.isEmpty ? nil : (column.name, held)
    }
  }

  /// Whether an issue is in a lane: by status id on a board read from Jira, else by name.
  public func holds(_ lane: Lane, status: String, statusId: String?) -> Bool {
    if id != nil, let statusId { return statusId == lane.id }

    return status == lane.name
  }

  /// The column an issue's status puts it in, if the board shows it.
  public func column(status: String, statusId: String?) -> String? {
    lanes.first { holds($0, status: status, statusId: statusId) }?.column
  }

  public func column(of issue: JiraIssue) -> String? { column(status: issue.status, statusId: issue.statusId) }

  /// The statuses an issue in `current` can move to, of those given, in their order: the ones its
  /// workflow's transitions lead to. Without transitions yet, every status but its own.
  public static func reachableStatuses(
    _ statuses: [String], from current: String, transitions: [JiraTransition]?
  )
    -> [String]
  {
    let reached = transitions.map { Set($0.map(\.status)) }

    return statuses.filter { $0 != current && reached?.contains($0) != false }
  }

  /// The statuses of the column an issue could be dropped into now: those its transitions reach, or
  /// while they're read, every one but its own.
  public func reachable(_ issue: JiraIssue, in column: String, transitions: [JiraTransition]?) -> [String] {
    Self.reachableStatuses(
      lanes.filter { $0.column == column }.map(\.name), from: issue.status, transitions: transitions)
  }

  /// What dropping an issue on a column does, as the web's board picks the transition: the first one
  /// leading to each of the column's statuses it can reach.
  public func drop(_ issue: JiraIssue, on column: String, transitions: [JiraTransition]) -> JiraDrop {
    let moves = reachable(issue, in: column, transitions: transitions).compactMap { status in
      transitions.first { $0.status == status }
    }

    guard let first = moves.first else { return self.column(of: issue) == column ? .stays : .unreachable }

    return moves.count == 1 ? .move(first) : .choose(moves)
  }

  /// The sub-tasks that are cards of their own: one in another column from its parent, or whose
  /// parent isn't on the board. One in its parent's column counts on the parent's card instead.
  public func subtaskCards(issues: [JiraIssue], subtasks: [JiraIssue]) -> [JiraIssue] {
    let parents = Dictionary(issues.map { ($0.key, column(of: $0)) }, uniquingKeysWith: { first, _ in first })

    return subtasks.filter { subtask in
      guard let key = subtask.parent?.key, let parent = parents[key], let parent else { return true }

      return parent != column(of: subtask)
    }
  }

  /// The column that's the board's backlog, which the web hides until asked: the one Jira names, or
  /// a first column called Backlog, or one all To do with another To do column after it.
  public var backlogColumn: String? {
    let shown = shownColumns.map(\.name)

    guard shown.count > 1 else { return nil }

    if let backlog { return shown.contains(backlog) ? backlog : nil }

    guard let first = columns.first, shown.contains(first.name) else { return nil }

    func allNew(_ column: Column) -> Bool {
      !column.statuses.isEmpty && column.statuses.allSatisfy { stages[$0.id] == "new" }
    }

    let named = first.name.trimmingCharacters(in: .whitespaces).lowercased() == "backlog"
    let waiting = allNew(first) && columns.dropFirst().contains(where: allNew)

    return named || waiting ? first.name : nil
  }

  /// The stage a status stands for: its lane's on this board, else the common name's, else Jira's
  /// category's, and not started without one.
  public func stage(status: String, category: String?) -> String {
    let name = status.trimmingCharacters(in: .whitespaces).lowercased()

    if let lane = lanes.first(where: { $0.name.lowercased() == name }), let stage = lane.stage { return stage }

    return Self.stage(status: status, category: category)
  }

  /// The stage a status stands for on no board in particular: the common name's, else Jira's
  /// category's, and not started without one.
  public static func stage(status: String, category: String?) -> String {
    let name = status.trimmingCharacters(in: .whitespaces).lowercased()
    let stages = Contract.shared.jiraStages

    return stages.named[name] ?? category.flatMap { stages.categories[$0] } ?? "new"
  }

}

/// The boards saved in Settings, from `/api/settings`: the default first, then each one opened.
public struct JiraBoards: Decodable, Sendable, Hashable {
  public let boards: [JiraBoard]

  private struct Saved: Decodable {
    let jiraBoard: JiraBoard
    let jiraBoards: [JiraBoard]?
  }

  private enum CodingKeys: String, CodingKey { case settings }

  public init(from decoder: any Decoder) throws {
    let saved = try decoder.container(keyedBy: CodingKeys.self).decode(Saved.self, forKey: .settings)
    var seen = Set<Int?>()

    boards = ([saved.jiraBoard] + (saved.jiraBoards ?? [])).filter { seen.insert($0.id).inserted }
  }

  /// The board a saved choice names, or the default one.
  public func board(chosen: Int) -> JiraBoard? { boards.first { choice(of: $0) == chosen } ?? boards.first }

  /// The choice the app saves for a board: 0 for the default, which reads without naming it, as the
  /// web asks for it, else Jira's id.
  public func choice(of board: JiraBoard) -> Int { board.id == boards.first?.id ? 0 : board.id ?? 0 }
}

extension VisorClient {
  private static func issuePath(_ key: String, _ rest: String = "") -> String {
    "/api/jira/issues/\(escape(key))\(rest)"
  }

  /// The boards saved in Settings.
  public func jiraBoards() async throws -> JiraBoards { try await get("/api/settings") }

  /// A board's issues and the sub-tasks that left their parents' columns; the default board reads
  /// without naming it, as the web asks for it.
  public func boardIssues(
    _ board: JiraBoard, of boards: JiraBoards, subtasks: Bool = false
  ) async throws
    -> [JiraIssue]
  {
    let base = subtasks ? "/api/jira/issues/board/subtasks" : "/api/jira/issues/board"
    let choice = boards.choice(of: board)

    return try await get(choice == 0 ? base : Self.path(base, ["board": String(choice)]))
  }

  public func searchJira(_ query: String) async throws -> [JiraIssue] {
    try await get(Self.path("/api/jira/issues/search", ["q": query]))
  }

  public func jiraIssue(_ key: String) async throws -> JiraIssueDetail { try await get(Self.issuePath(key)) }

  /// Where Jira's workflow lets an issue move from its status now.
  public func transitions(of key: String) async throws -> [JiraTransition] {
    try await get(Self.issuePath(key, "/transitions"), as: [JiraTransition].self)
  }

  public func move(_ key: String, by transition: JiraTransition) async throws {
    try await send(Self.issuePath(key, "/transitions"), ["id": transition.id])
  }

  public func comment(on key: String, _ body: String) async throws {
    try await send(Self.issuePath(key, "/comments"), ["body": body])
  }

  /// Who an issue can be assigned to, by what's typed.
  public func assignees(of key: String, matching query: String) async throws -> [JiraPerson] {
    try await get(Self.path(Self.issuePath(key, "/users"), ["q": query]))
  }

  /// Assigns an issue to someone, or nobody with nil.
  public func assign(_ key: String, to account: String?) async throws {
    try await send(Self.issuePath(key, "/assignee"), ["accountId": account.map(JSONValue.string) ?? .null])
  }

  /// Starts Visor's staged workflow on an issue, and answers the run's key.
  public func startWork(on key: String, runtime: WorkspaceRuntime) async throws -> String {
    nonisolated struct Started: Decodable { let key: String }

    return try await post(
      "/api/jira/\(Self.escape(key))/start", ["workspaceRuntime": runtime.rawValue], as: Started.self
    )
    .key
  }
}
