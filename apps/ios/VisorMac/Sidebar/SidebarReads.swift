import Foundation
import Observation
import SwiftUI
import VisorKit

@Observable
final class SidebarReads {
  let jira = JiraBoardModel()

  func overview(_ queries: QueryStore) -> Cached<GithubOverview> { queries[GitHubService.overview] }

  func issues(_ queries: QueryStore) -> Cached<[JiraIssue]>? { jira.issueQueries(queries).map { queries[$0.issues] } }

  func cronChats(_ app: AppModel) -> [Ticket] {
    cronQueries(app.dashboard).flatMap { app.queries[$0].value ?? [] }
  }

  func watch(_ scope: SidebarGroup.Scope, _ app: AppModel) async {
    switch scope {
    case .github: await overview(app.queries).watch()
    case .jira:
      await app.queries[SettingsService.snapshot].load()
      await issues(app.queries)?.watch()
    case .crons:
      for query in cronQueries(app.dashboard) { await app.queries[query].load() }
    default: break
    }
  }

  private func cronQueries(_ dashboard: Dashboard?) -> [Query<[Ticket]>] {
    ChatsService.archived(keys: Self.archivedRuns(dashboard))
  }

  static func archivedRuns(_ dashboard: Dashboard?) -> [String] {
    (dashboard?.crons ?? []).flatMap { ($0.runs ?? []).compactMap(\.chat) }
      .filter { dashboard?.conversation($0) == nil }
  }
}

struct SidebarScoped {
  let groups: [SidebarGroup]
  let menu: [ConversationFilters.Heading]
  let label: String
  let empty: String?
  var problem: String?

  @MainActor
  init?(
    _ scope: SidebarGroup.Scope, search: SidebarSearch, reads: SidebarReads, app: AppModel, viewing: String?,
    stacks: [String: Bool] = [:]
  ) {
    let find = Find(term: search.query.trimmingCharacters(in: .whitespaces), chosen: search.chosen)

    switch scope {
    case .github:
      let read = reads.overview(app.queries)

      self.init(pulls: read.value?.open, needs: app.live.needs, find: find, viewing: viewing, stacks: stacks)
      if read.value == nil, read.problem != nil { problem = "GitHub is unavailable." }
    case .jira:
      let read = reads.issues(app.queries)

      self.init(issues: read?.value, board: reads.jira.board(app.queries), needs: app.live.needs, find: find)
      if read?.value == nil, read?.problem != nil { problem = "Jira is unavailable." }
    case .crons:
      self.init(app.dashboard, archived: reads.cronChats(app), needs: app.live.needs, find: find)
    default: return nil
    }
  }

  private struct Find {
    let term: String
    let chosen: Set<String>

    var active: Bool { !term.isEmpty || !chosen.isEmpty }

    func matches(_ words: String?...) -> Bool {
      term.isEmpty || words.contains { $0?.localizedStandardContains(term) == true }
    }
  }

  private init(
    pulls: GithubPulls?, needs: Needs, find: Find, viewing: String?, stacks: [String: Bool]
  ) {
    label = "Filter pull requests"

    guard let pulls else {
      (groups, menu, empty) = ([], [], nil)
      return
    }

    let covered = Set(needs.rows.flatMap(\.pulls))
    let authored = Set(pulls.authored.map(\.id))
    let reviewing = Set(pulls.reviewing.map(\.id))
    let all = (pulls.authored + pulls.reviewing).unique
    var repositories: [String] = []

    for pull in all where !repositories.contains(pull.repository) { repositories.append(pull.repository) }

    let filters: [ListFilter<GithubPull>] =
      [
        ListFilter(id: "mine", label: "Your PRs", group: "Show") { authored.contains($0.id) },
        ListFilter(id: "review", label: "Review requests", group: "Show") { reviewing.contains($0.id) },
      ] + GithubFilters.authored.map { $0.grouped("State") }
      + repositories.map { name in
        ListFilter(id: "repo:\(name)", label: name, group: "Repository") { $0.repository == name }
      }
    let typed = all.filter { find.matches($0.title, $0.repository, "#\($0.number)", $0.branch, $0.author) }
    let shown = ListFilter.narrow(typed, by: filters, chosen: find.chosen).filter {
      find.active || SidebarRow.pullId($0.repository, $0.number) == viewing || !covered.contains($0.id)
    }

    menu = ListFilter.menu(typed, filters: filters, chosen: find.chosen)
    groups = repositories.compactMap { repository in
      let mine = shown.filter { $0.repository == repository }

      return mine.isEmpty ? nil : Self.repository(repository, mine, viewing: viewing, stacks: stacks)
    }
    empty =
      !shown.isEmpty
      ? nil
      : find.active
        ? "No matching pull requests."
        : all.isEmpty ? "No open pull requests or review requests." : "No other open pull requests."
  }

  private static func repository(
    _ name: String, _ pulls: [GithubPull], viewing: String?, stacks: [String: Bool]
  ) -> SidebarGroup {
    let rows = GithubPulls.entries(pulls).flatMap { entry -> [SidebarRow] in
      switch entry {
      case .pull(let pull): return [SidebarRow(pull)]
      case .stack(let stack):
        let open =
          stacks[stack.id]
          ?? (stack.attention || stack.pulls.contains { SidebarRow.pullId($0.repository, $0.number) == viewing })

        return [SidebarRow(stack, open: open)] + (open ? stack.pulls.map { SidebarRow($0, nested: true) } : [])
      }
    }

    return SidebarGroup(id: "repo:\(name)", title: name, rows: rows, count: pulls.count)
  }

  private static let ended: Set<String> = ["merged", "done", "stopped"]

  private init(issues: [JiraIssue]?, board: JiraBoard?, needs: Needs, find: Find) {
    label = "Filter my tickets"

    guard let issues else {
      (groups, menu, empty) = ([], [], nil)
      return
    }

    let covered = Set(needs.rows.filter { $0.needMark == .jira || $0.needMark == .github }.compactMap(\.ref))
    let lanes = board?.lanes.map(\.name) ?? []
    let place = { (status: String) in lanes.firstIndex(of: status) ?? lanes.count }
    let stage = { (issue: JiraIssue) in
      board?.stage(status: issue.status, category: issue.statusCategory)
        ?? JiraBoard.stage(status: issue.status, category: issue.statusCategory)
    }
    let mine = issues.filter { $0.mine == true }
    let typed = mine.filter { find.matches("\($0.key) \($0.summary)") }.sorted { place($0.status) < place($1.status) }
    var statuses: [String] = []

    for issue in typed where !statuses.contains(issue.status) { statuses.append(issue.status) }

    let filters = statuses.map { status in
      ListFilter<JiraIssue>(id: status, label: status, group: "Status") { $0.status == status }
    }
    let shown = ListFilter.narrow(typed, by: filters, chosen: find.chosen).filter {
      find.active || !covered.contains($0.key) && !Self.ended.contains(stage($0))
    }

    menu = ListFilter.menu(typed, filters: filters, chosen: find.chosen)
    groups = [
      SidebarGroup(
        id: "tickets", title: "My tickets", rows: shown.map { SidebarRow($0, stage: stage($0)) }, count: shown.count)
    ]
    empty =
      !shown.isEmpty
      ? nil
      : find.active
        ? "No matching tickets."
        : mine.isEmpty ? "Nothing on the board is assigned to you." : "No other active tickets."
  }

  private init(_ dashboard: Dashboard?, archived: [Ticket], needs: Needs, find: Find) {
    label = "Filter cron conversations"

    guard let dashboard else {
      (groups, menu, empty) = ([], [], nil)
      return
    }

    let filters: [ListFilter<CronChat>] = [
      ListFilter(id: "attention", label: "Needs attention", group: "Show") { $0.wantsOwner },
      ListFilter(id: "working", label: "Working", group: "Show") { $0.chat.status == .running },
      ListFilter(id: "answered", label: "Answered", group: "Show") { [.waiting, .completed].contains($0.chat.status) },
    ]
    let typed = CronChat.all(dashboard, archived: archived).filter {
      find.matches($0.name, $0.chat.summary, $0.chat.key, $0.chat.repository, $0.run?.error)
    }
    let matching = ListFilter.narrow(typed, by: filters, chosen: find.chosen)
    let waiting = Set(needs.rows.compactMap(\.conversation))
    let listed = matching.filter { !waiting.contains($0.chat.key) }
    let attention = listed.filter(\.wantsOwner)
    let recent = listed.filter { !$0.wantsOwner }

    menu = ListFilter.menu(typed, filters: filters, chosen: find.chosen)
    groups =
      (attention.isEmpty
        ? []
        : [
          SidebarGroup(
            id: "crons.attention", title: "Needs attention", rows: attention.map(SidebarRow.init),
            count: attention.count)
        ]) + [
        SidebarGroup(id: "crons.recent", title: "Recent runs", rows: recent.map(SidebarRow.init), count: recent.count)
      ]
    empty =
      matching.isEmpty ? (find.active ? "No matching cron conversations." : "No cron conversations yet.") : nil
  }
}

nonisolated struct CronChat: Sendable {
  let chat: Ticket
  let name: String
  let run: CronRun?

  var at: Date { run.flatMap { ISO8601.date($0.at) } ?? ISO8601.date(chat.createdAt) ?? chat.updated }

  var runFailed: Bool { run?.status == "failed" }

  var wantsOwner: Bool { chat.status == .approval || chat.status == .blocked || runFailed }

  // oxlint-disable-next-line visor/comments -- the server records a run after its chat starts and prunes old runs
  /// A chat can start before its run is recorded and a cron keeps only its latest runs, so cron chats without a run are
  /// listed too.
  static func all(_ dashboard: Dashboard, archived: [Ticket]) -> [CronChat] {
    let open = dashboard.conversations + archived
    let chats = Dictionary(open.map { ($0.key, $0) }) { first, _ in first }
    let recorded = (dashboard.crons ?? []).flatMap { cron in
      (cron.runs ?? []).compactMap { run in
        run.chat.flatMap { chats[$0] }.map { CronChat(chat: $0, name: cron.title, run: run) }
      }
    }
    let linked = Set(recorded.map(\.chat.key))
    let unrecorded = open.filter { $0.origin == "cron" && !linked.contains($0.key) }
      .map { CronChat(chat: $0, name: $0.summary, run: nil) }
    var seen = Set<String>()

    return (recorded + unrecorded).sorted { $0.at > $1.at }.filter { seen.insert($0.chat.key).inserted }
  }
}
