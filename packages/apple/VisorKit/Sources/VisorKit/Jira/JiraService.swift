import Foundation

public enum JiraService {
  public static let root = QueryKey("jira")
  public static let boardRoot = root.appending("board")

  private static func issuePath(_ key: String, _ rest: String = "") -> String {
    "/api/jira/issues/\(VisorClient.escape(key))\(rest)"
  }

  public static func issues(on board: JiraBoard, of boards: JiraBoards, subtasks: Bool = false) -> Query<[JiraIssue]> {
    let base = subtasks ? "/api/jira/issues/board/subtasks" : "/api/jira/issues/board"
    let choice = boards.choice(of: board)

    return .get(
      boardRoot.appending(String(choice), subtasks ? "subtasks" : "issues"),
      choice == 0 ? base : VisorClient.path(base, ["board": String(choice)]))
  }

  public static func issue(_ key: String) -> Query<JiraIssueDetail> {
    .get(root.appending("issue", key), issuePath(key))
  }

  public static func transitions(of key: String) -> Query<[JiraTransition]> {
    .get(root.appending("issue", key, "transitions"), issuePath(key, "/transitions"), saved: false)
  }

  public static func search(_ text: String) -> Query<[JiraIssue]> {
    .get(root.appending("search", text), VisorClient.path("/api/jira/issues/search", ["q": text]), saved: false)
  }

  public static func assignees(of key: String, matching text: String) -> Query<[JiraPerson]> {
    .get(
      root.appending("issue", key, "assignees", text),
      VisorClient.path(issuePath(key, "/users"), ["q": text]), fresh: Contract.shared.queryTiming.lookups.fresh,
      saved: false)
  }

  public static let assigned = Query<[Dashboard.JiraState.Candidate]>.get(
    root.appending("assigned"), "/api/jira/assigned", fresh: Contract.shared.queryTiming.jiraAssigned.fresh,
    every: Contract.shared.queryTiming.jiraAssigned.every)

  public static let connection = Query<JiraConnection>.get(
    root.appending("connection"), "/api/jira/connection", saved: false)

  public static func save(_ update: JiraLoginUpdate) -> Mutation<JiraConnection> {
    Mutation { try await $0.post("/api/jira/connection", update) }
      .settling {
        $0.clear(root)
        $0.set(connection, $1)
      }
      .invalidating(SettingsService.snapshot.key, ChatsService.conversations)
  }

  public static let boardList = Query<JiraBoardList>.get(
    root.appending("boards"), "/api/jira/boards", fresh: Contract.shared.queryTiming.lookups.fresh)

  public static func searchBoards(_ text: String) -> Query<[JiraBoardSummary]> {
    .get(
      root.appending("boards", "search", text), VisorClient.path("/api/jira/boards/search", ["q": text]),
      fresh: Contract.shared.queryTiming.lookups.fresh, saved: false)
  }

  public static func move(
    _ key: String, by transition: JiraTransition, shown: [Query<[JiraIssue]>] = []
  )
    -> Mutation<Void>
  {
    Mutation { try await $0.send(issuePath(key, "/transitions"), ["id": transition.id]) }
      .editing { store in
        for list in shown {
          store.update(list) { issues in
            issues = issues.map {
              $0.key == key ? $0.moved(to: transition.status, category: transition.statusCategory) : $0
            }
          }
        }
      }
      .invalidating(boardRoot, root.appending("issue", key), root.appending("assigned"))
  }

  public static func comment(on key: String, _ body: String) -> Mutation<Void> {
    Mutation { try await $0.send(issuePath(key, "/comments"), ["body": body]) }
      .invalidating(root.appending("issue", key))
  }

  public static func describe(_ key: String, as body: String, over base: String) -> Mutation<Void> {
    Mutation { try await $0.send(issuePath(key, "/description"), ["body": body, "base": base]) }
      .invalidating(root.appending("issue", key))
  }

  public static func assign(_ key: String, to account: String?) -> Mutation<Void> {
    Mutation { try await $0.send(issuePath(key, "/assignee"), ["accountId": account.map(JSONValue.string) ?? .null]) }
      .invalidating(root.appending("issue", key), boardRoot, root.appending("assigned"))
  }

  public static func startWork(on key: String, in pick: RunsIn.Pick?) -> Mutation<String> {
    nonisolated struct Started: Decodable { let key: String }

    return Mutation {
      try await $0.post(
        "/api/jira/\(VisorClient.escape(key))/start", pick.map { ["vm": $0] } ?? [:],
        as: Started.self
      )
      .key
    }
    .invalidating(root.appending("assigned"))
  }

  public static func openBoard(_ id: Int) -> Mutation<Void> {
    Mutation { try await $0.send("/api/jira/boards/\(id)/open") }.invalidating(SettingsService.snapshot.key, boardRoot)
  }

  public static func defaultBoard(_ id: Int) -> Mutation<Void> {
    Mutation { try await $0.send("/api/jira/boards/\(id)/default") }
      .invalidating(SettingsService.snapshot.key, boardRoot)
  }

  public static let refreshBoards = Mutation {
    try await $0.post("/api/jira/boards/refresh", as: JiraBoardList.self)
  }
  .settling { $0.set(boardList, $1) }
  .invalidating(SettingsService.snapshot.key, boardRoot)
}
