import VisorKit

struct SidebarRow: Identifiable {
  enum Target {
    case conversation(Ticket)
    case need(NeedRow, Ticket?)
    case pull(GithubPull)
    case issue(JiraIssue, stage: String)
    case assigned(Dashboard.JiraState.Candidate)
  }

  let id: String
  let title: String
  let detail: String
  let key: String?
  let target: Target

  init(_ ticket: Ticket) {
    id = ticket.key
    title = ticket.summary
    detail = ticket.isChat ? ticket.statusLine : ticket.runningDetail
    key = ticket.shownKey
    target = .conversation(ticket)
  }

  init(_ need: NeedRow, ticket: Ticket?) {
    id = need.instance == nil ? need.conversation ?? "need:\(need.id)" : "need:\(need.id)"
    title = need.title
    detail = need.subtitle
    key = need.conversation == nil ? nil : ticket?.shownKey ?? need.ref
    target = .need(need, need.instance == nil ? ticket : nil)
  }

  init(_ pull: GithubPull) {
    id = Self.pullId(pull.repository, pull.number)
    title = pull.title
    detail = pull.statusLabel
    key = "#\(pull.number)"
    target = .pull(pull)
  }

  init(_ issue: JiraIssue, stage: String) {
    id = Self.issueId(issue.key)
    title = issue.summary
    detail = issue.status
    key = issue.key
    target = .issue(issue, stage: stage)
  }

  init(_ candidate: Dashboard.JiraState.Candidate) {
    id = Self.issueId(candidate.key)
    title = candidate.summary
    detail = candidate.key
    key = candidate.key
    target = .assigned(candidate)
  }

  static func pullId(_ repository: String, _ number: Int) -> String { "pull:\(repository)#\(number)" }

  static func issueId(_ key: String) -> String { "jira:\(key)" }

  var need: NeedRow? {
    guard case .need(let need, _) = target else { return nil }

    return need
  }

  var ticket: Ticket? {
    switch target {
    case .conversation(let ticket): ticket
    case .need(_, let ticket): ticket
    default: nil
    }
  }

  func open(_ app: AppModel) {
    switch target {
    case .conversation: app.showConversation(id)
    case .need(let need, _): app.showNeed(need)
    case .pull(let pull): app.show([.github, .pull(pull.repository, pull.number)])
    case .issue(let issue, _): app.show([.jira, .jiraIssue(issue.key)])
    case .assigned(let candidate): app.show([.work, .jiraIssue(candidate.key)])
    }
  }
}

struct SidebarGroup: Identifiable {
  let id: String
  let title: String
  let rows: [SidebarRow]
  var counted = false
  var project: String?
  var heads = false
  var count: Int?
  var more = 0
  var isSection = false

  static let projectsHeading = "projects"
  static let needsShown = 7
  private static let ended: Set<String> = ["merged", "done", "stopped"]

  enum Scope {
    case chats
    case work
    case github
    case jira
    case other

    init(_ place: Place) {
      self =
        switch place {
        case .home, .chats: .chats
        case .work: .work
        case .github: .github
        case .jira: .jira
        default: .other
        }
    }

    var conversations: Bool { self != .github && self != .jira }

    var prompt: String {
      switch self {
      case .github: "Search pull requests"
      case .jira: "Search my tickets"
      default: "Search conversations"
      }
    }
  }

  static func all(
    _ dashboard: Dashboard?, needs: Needs, scope: Scope, projects: [String]? = nil, own: [SidebarGroup] = [],
    allNeeds: Bool = false
  ) -> [SidebarGroup] {
    var shown = Set<String>()

    func fresh(_ rows: [SidebarRow]) -> [SidebarRow] { rows.filter { shown.insert($0.id).inserted } }

    let needing = fresh(
      needs.rows.map { SidebarRow($0, ticket: $0.conversation.flatMap { dashboard?.conversation($0) }) })
    let cut = allNeeds ? needing.count : min(needing.count, needsShown)
    let waiting = SidebarGroup(
      id: "needs", title: "Needs you", rows: Array(needing.prefix(cut)), counted: true, count: needing.count,
      more: needing.count - cut)

    guard let dashboard, scope.conversations else {
      return [waiting].filter { !$0.rows.isEmpty } + own.filter { !$0.rows.isEmpty }
    }

    let running = SidebarGroup(
      id: "running", title: "Working", rows: fresh(dashboard.running.map(SidebarRow.init)), counted: true)
    let sections = arranged(dashboard.sections ?? [], projects).filter { shows($0, in: scope) }.map { section in
      SidebarGroup(
        id: section.id, title: title(section, in: dashboard),
        rows: fresh(section.keys.compactMap(dashboard.conversation).map(SidebarRow.init)),
        counted: section.id == Dashboard.Section.chats, project: section.project, isSection: true)
    }
    let named = sections.filter { $0.project != nil && !$0.rows.isEmpty }
    let heading =
      scope == .work && !named.isEmpty
      ? [SidebarGroup(id: projectsHeading, title: "Projects", rows: [], heads: true, count: named.count)] : []

    return ([waiting, running] + sections.filter { $0.project == nil } + heading + named + assigned(dashboard, scope))
      .filter { !$0.rows.isEmpty || $0.heads }
  }

  static func pulls(_ pulls: GithubPulls?, needs: Needs, viewing: String?, searching: Bool) -> [SidebarGroup] {
    guard let pulls else { return [] }

    let covered = Set(
      needs.rows.compactMap { row -> String? in
        guard case .pull(let repository, let number)? = row.link else { return nil }

        return SidebarRow.pullId(repository, number)
      })
    var seen = Set<String>()
    let listed = (pulls.authored + pulls.reviewing).filter { seen.insert($0.id).inserted }
      .filter { pull in
        let id = SidebarRow.pullId(pull.repository, pull.number)

        return searching || id == viewing || !covered.contains(id)
      }

    var repositories: [String] = []

    for pull in listed where !repositories.contains(pull.repository) { repositories.append(pull.repository) }

    return repositories.map { repository in
      SidebarGroup(
        id: "repo:\(repository)", title: repository,
        rows: listed.filter { $0.repository == repository }.map(SidebarRow.init), counted: true)
    }
  }

  static func tickets(_ issues: [JiraIssue]?, board: JiraBoard?, needs: Needs, searching: Bool) -> [SidebarGroup] {
    guard let issues else { return [] }

    let covered = Set(needs.rows.filter { $0.needMark == .jira || $0.needMark == .github }.compactMap(\.ref))
    let statuses = board?.lanes.map(\.name) ?? []
    let order = { (issue: JiraIssue) in statuses.firstIndex(of: issue.status) ?? statuses.count }
    let stage = { (issue: JiraIssue) in
      board?.stage(status: issue.status, category: issue.statusCategory)
        ?? JiraBoard.stage(status: issue.status, category: issue.statusCategory)
    }
    let mine = issues.filter {
      $0.mine == true && (searching || !covered.contains($0.key) && !ended.contains(stage($0)))
    }
    .sorted { order($0) < order($1) }

    return [
      SidebarGroup(
        id: "tickets", title: "My tickets", rows: mine.map { SidebarRow($0, stage: stage($0)) }, counted: true)
    ]
  }

  private static func assigned(_ dashboard: Dashboard, _ scope: Scope) -> [SidebarGroup] {
    guard scope == .work, dashboard.jira?.panel == true else { return [] }

    let candidates = (dashboard.jira?.candidates ?? []).filter { dashboard.conversation($0.key) == nil }

    return [SidebarGroup(id: "assigned", title: "Assigned", rows: candidates.map(SidebarRow.init), counted: true)]
  }

  private static func shows(_ section: Dashboard.Section, in scope: Scope) -> Bool {
    switch scope {
    case .chats: section.id == Dashboard.Section.chats
    case .work: section.id != Dashboard.Section.chats
    default: false
    }
  }

  private static func arranged(_ sections: [Dashboard.Section], _ projects: [String]?) -> [Dashboard.Section] {
    guard let projects else { return sections }

    var moved = sections.filter { $0.project != nil }
      .sorted {
        (projects.firstIndex(of: $0.project ?? "") ?? .max) < (projects.firstIndex(of: $1.project ?? "") ?? .max)
      }
      .makeIterator()

    return sections.map { $0.project == nil ? $0 : moved.next() ?? $0 }
  }

  private static func title(_ section: Dashboard.Section, in dashboard: Dashboard) -> String {
    guard let path = section.project else { return section.id == Dashboard.Section.chats ? "Chats" : "Unsorted" }

    return (dashboard.projects?.first { $0.path == path } ?? Project(path: path)).name
  }
}
