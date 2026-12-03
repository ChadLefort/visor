import Foundation

public struct JiraBoardSummary: Decodable, Sendable, Hashable, Identifiable {
  public struct Project: Decodable, Sendable, Hashable {
    public let key: String
    public let name: String
  }

  public let id: Int
  public let name: String
  public let type: String
  public let project: Project?

  public var typeLabel: String { Contract.shared.jiraBoardTypes[type] ?? type }

  public func matches(_ query: String) -> Bool {
    let typed = query.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()

    return typed.isEmpty || "\(name) \(project?.key ?? "") \(project?.name ?? "")".lowercased().contains(typed)
  }
}

public struct JiraBoardList: Decodable, Sendable, Hashable {
  public struct Group: Sendable, Hashable, Identifiable {
    public let key: String
    public let name: String
    public let boards: [JiraBoardSummary]

    public var id: String { key }
  }

  public let boards: [JiraBoardSummary]
  // oxlint-disable-next-line visor/comments
  /// False when Jira has more boards than one read lists, so finding one searches Jira.
  public let complete: Bool
  public let failed: [String]?

  public static func grouped(_ boards: [JiraBoardSummary]) -> [Group] {
    var order: [String] = []
    var held: [String: [JiraBoardSummary]] = [:]

    for board in boards {
      let key = board.project?.key ?? ""

      if held[key] == nil { order.append(key) }

      held[key, default: []].append(board)
    }

    return (order.filter { !$0.isEmpty } + order.filter(\.isEmpty)).map { key in
      let boards = held[key] ?? []

      return Group(key: key, name: boards.first?.project?.name ?? "Other boards", boards: boards)
    }
  }
}

extension VisorClient {
  public func jiraBoardList() async throws -> JiraBoardList { try await get("/api/jira/boards") }

  public func searchJiraBoards(_ query: String) async throws -> [JiraBoardSummary] {
    try await get(Self.path("/api/jira/boards/search", ["q": query]))
  }

  public func openJiraBoard(_ id: Int) async throws { try await send("/api/jira/boards/\(id)/open") }

  public func defaultJiraBoard(_ id: Int) async throws { try await send("/api/jira/boards/\(id)/default") }

  public func refreshJiraBoards() async throws -> JiraBoardList {
    try await post("/api/jira/boards/refresh", as: JiraBoardList.self)
  }
}
