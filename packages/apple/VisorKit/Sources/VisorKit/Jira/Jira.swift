import Foundation

/// Someone on a Jira issue. Their photo is an https address the server fetches through
/// `/api/jira/avatar`, since the phone can't sign in to Jira itself.
public struct JiraPerson: Decodable, Sendable, Hashable, Identifiable {
  public let accountId: String
  public let name: String
  public let avatar: String?

  public var id: String { accountId }

  public var mention: String { "[@\(name)](mention:\(accountId))" }

  public init(accountId: String, name: String, avatar: String? = nil) {
    self.accountId = accountId
    self.name = name
    self.avatar = avatar
  }
}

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
  public private(set) var statusId: String?
  /// Jira's own grouping: `new`, `indeterminate` or `done`.
  public private(set) var statusCategory: String?
  public let type: String
  public let priority: String
  public let assignee: JiraPerson?
  public let updated: String
  public let url: String?
  public let mine: Bool?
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

public struct JiraComment: Decodable, Sendable, Hashable, Identifiable {
  public let id: String
  public let author: JiraPerson?
  public let body: String
  public let created: String
}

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
  public let viewer: String
  public let started: Bool
  public let description: String
  public let descriptionEditable: Bool
  public let descriptionLocked: String?
  public let reporter: JiraPerson?
  public let created: String?
  public let labels: [String]
  public let subtasks: [Subtask]
  public let comments: [JiraComment]

  private enum CodingKeys: String, CodingKey {
    case viewer, started, description, descriptionEditable, descriptionLocked, reporter, created, labels, subtasks,
      comments
  }

  // The issue's own fields sit beside the rest, as the server spreads them.
  public init(from decoder: any Decoder) throws {
    let container = try decoder.container(keyedBy: CodingKeys.self)

    issue = try JiraIssue(from: decoder)
    viewer = try container.decode(String.self, forKey: .viewer)
    started = try container.decodeIfPresent(Bool.self, forKey: .started) ?? false
    description = try container.decode(String.self, forKey: .description)
    descriptionEditable = try container.decodeIfPresent(Bool.self, forKey: .descriptionEditable) ?? false
    descriptionLocked = try container.decodeIfPresent(String.self, forKey: .descriptionLocked)
    reporter = try container.decodeIfPresent(JiraPerson.self, forKey: .reporter)
    created = try container.decodeIfPresent(String.self, forKey: .created)
    labels = try container.decode([String].self, forKey: .labels)
    subtasks = try container.decode([Subtask].self, forKey: .subtasks)
    comments = try container.decode([JiraComment].self, forKey: .comments)
  }
}

public struct JiraTransition: Decodable, Sendable, Hashable, Identifiable {
  public let id: String
  public let name: String
  public let status: String
  public let statusCategory: String?
}

public enum JiraDrop: Sendable, Hashable {
  case stays
  case move(JiraTransition)
  case choose([JiraTransition])
  case unreachable
}

public struct JiraBoard: Decodable, Sendable, Hashable {
  public struct Status: Codable, Sendable, Hashable {
    public let id: String
    public let name: String

    public init(id: String, name: String) {
      self.id = id
      self.name = name
    }
  }

  public struct Column: Codable, Sendable, Hashable {
    public let name: String
    public let statuses: [Status]

    public init(name: String, statuses: [Status]) {
      self.name = name
      self.statuses = statuses
    }
  }

  public struct Lane: Sendable, Hashable {
    public let id: String
    public let name: String
    public let column: String
    public let stage: String?
  }

  struct AssignedEmpty: Decodable, Sendable {
    let some: String
    let none: String
  }

  public let id: Int?
  public let name: String
  public let projectKeys: [String]
  public let columns: [Column]
  public let stages: [String: String]
  public let backlog: String?
  public let lanes: [Lane]

  public init(
    id: Int?, name: String, projectKeys: [String], columns: [Column], stages: [String: String], backlog: String? = nil
  ) {
    self.id = id
    self.name = name
    self.projectKeys = projectKeys
    self.columns = columns
    self.stages = stages
    self.backlog = backlog
    lanes = Self.lanes(columns, stages: stages)
  }

  private enum CodingKeys: String, CodingKey {
    case id, name, projectKeys, columns, stages, backlog
  }

  public init(from decoder: any Decoder) throws {
    let container = try decoder.container(keyedBy: CodingKeys.self)

    id = try container.decodeIfPresent(Int.self, forKey: .id)
    name = try container.decode(String.self, forKey: .name)
    projectKeys = try container.decodeIfPresent([String].self, forKey: .projectKeys) ?? []
    columns = try container.decode([Column].self, forKey: .columns)
    stages = try container.decode([String: String].self, forKey: .stages)
    backlog = try container.decodeIfPresent(String.self, forKey: .backlog)
    lanes = Self.lanes(columns, stages: stages)
  }

  private static func lanes(_ columns: [Column], stages: [String: String]) -> [Lane] {
    columns.flatMap { column in
      column.statuses.compactMap { status in
        let stage = stages[status.id]

        return stage == "ignore" ? nil : Lane(id: status.id, name: status.name, column: column.name, stage: stage)
      }
    }
  }

  public var shownColumns: [(name: String, lanes: [Lane])] {
    columns.compactMap { column in
      let held = lanes.filter { $0.column == column.name }

      return held.isEmpty ? nil : (column.name, held)
    }
  }

  public func holds(_ lane: Lane, status: String, statusId: String?) -> Bool {
    if id != nil, let statusId { return statusId == lane.id }

    return status == lane.name
  }

  public func column(status: String, statusId: String?) -> String? {
    lanes.first { holds($0, status: status, statusId: statusId) }?.column
  }

  public func column(of issue: JiraIssue) -> String? { column(status: issue.status, statusId: issue.statusId) }

  public func boardStage(status: String, statusId: String?) -> String? {
    lanes.first { holds($0, status: status, statusId: statusId) }?.stage
  }

  private var building: [String] { lanes.filter { $0.stage == "building" }.map(\.name) }

  /// Whether a status maps to Building, so there's somewhere for a ticket to start.
  public var startsWork: Bool { !building.isEmpty }

  public var assignedEmpty: String {
    let words = Contract.shared.assignedEmpty

    guard startsWork else { return words.none }

    return words.some.replacingOccurrences(
      of: "{building}", with: building.formatted(.list(type: .or).locale(Locale(identifier: "en_US"))))
  }

  public func isStartable(
    key: String, status: String, statusId: String?, assigneeAccountId: String?, viewer: String, started: Bool = false
  ) -> Bool {
    guard !started, !viewer.isEmpty, assigneeAccountId == viewer, JiraKey.matches(key) else { return false }

    let project = String(key.split(separator: "-", maxSplits: 1).first ?? "")

    return projectKeys.contains(project) && boardStage(status: status, statusId: statusId) == "building"
  }

  public func isStartable(_ detail: JiraIssueDetail, admitted: Bool = false) -> Bool {
    isStartable(
      key: detail.issue.key, status: detail.issue.status, statusId: detail.issue.statusId,
      assigneeAccountId: detail.issue.assignee?.accountId, viewer: detail.viewer, started: detail.started || admitted)
  }

  public static func reachableStatuses(
    _ statuses: [String], from current: String, transitions: [JiraTransition]?
  )
    -> [String]
  {
    let reached = transitions.map { Set($0.map(\.status)) }

    return statuses.filter { $0 != current && reached?.contains($0) != false }
  }

  public func reachable(_ issue: JiraIssue, in column: String, transitions: [JiraTransition]?) -> [String] {
    Self.reachableStatuses(
      lanes.filter { $0.column == column }.map(\.name), from: issue.status, transitions: transitions)
  }

  public func drop(_ issue: JiraIssue, on column: String, transitions: [JiraTransition]) -> JiraDrop {
    let moves = reachable(issue, in: column, transitions: transitions).compactMap { status in
      transitions.first { $0.status == status }
    }

    guard let first = moves.first else { return self.column(of: issue) == column ? .stays : .unreachable }

    return moves.count == 1 ? .move(first) : .choose(moves)
  }

  public func subtaskCards(issues: [JiraIssue], subtasks: [JiraIssue]) -> [JiraIssue] {
    let parents = Dictionary(issues.map { ($0.key, column(of: $0)) }, uniquingKeysWith: { first, _ in first })

    return subtasks.filter { subtask in
      guard let key = subtask.parent?.key, let parent = parents[key], let parent else { return true }

      return parent != column(of: subtask)
    }
  }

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

  public func stage(status: String, category: String?) -> String {
    let name = status.trimmingCharacters(in: .whitespaces).lowercased()

    if let lane = lanes.first(where: { $0.name.lowercased() == name }), let stage = lane.stage { return stage }

    return Self.stage(status: status, category: category)
  }

  public static func stage(status: String, category: String?) -> String {
    let name = status.trimmingCharacters(in: .whitespaces).lowercased()
    let stages = Contract.shared.jiraStages

    return stages.named[name] ?? category.flatMap { stages.categories[$0] } ?? "new"
  }

}

public struct JiraBoards: Sendable, Hashable {
  public let boards: [JiraBoard]

  public init(_ saved: SettingsSnapshot) throws {
    let chosen = try (saved.settings[SettingKey.jiraBoard.rawValue] ?? .null).decode(JiraBoard.self)
    let opened = try saved.settings[SettingKey.jiraBoards.rawValue]?.decode([JiraBoard].self) ?? []
    var seen = Set<Int?>()

    boards = ([chosen] + opened).filter { seen.insert($0.id).inserted }
  }

  public var defaultBoard: JiraBoard? { boards.first }

  public var defaultId: Int? { boards.first?.id }

  public func board(chosen: Int) -> JiraBoard? { boards.first { $0.id == chosen } ?? boards.first }

  public func choice(of board: JiraBoard) -> Int { board.id == boards.first?.id ? 0 : board.id ?? 0 }
}
