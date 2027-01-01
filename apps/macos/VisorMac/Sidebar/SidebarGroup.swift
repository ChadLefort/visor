import Foundation
import VisorKit

struct SidebarRow: Identifiable, Equatable {
  struct Runs: Hashable {
    let marks: [RunStanding]
    let open: Bool

    var count: Int { marks.count }
  }

  private(set) var id: String
  let title: String
  let detail: String
  let key: String?
  let target: SidebarTarget
  var nested = false
  var mark: RunStanding?
  var runs: Runs?

  init(_ ticket: Ticket) {
    id = ticket.key
    title = ticket.summary
    detail = ticket.isChat ? ticket.statusLine : ticket.runningDetail
    key = ticket.shownKey
    target = .conversation(ticket)
    mark = ticket.isChat ? ticket.chatMark : nil
  }

  var again: SidebarRow {
    var row = self

    row.id = "again:\(id)"

    return row
  }

  init(run: Ticket, listed: Bool) {
    id = listed ? "run:\(run.key)" : run.key
    title = run.summary
    detail = run.isChat ? run.statusLine : run.runningDetail
    key = nil
    target = .conversation(run)
    nested = true
    mark = run.runMark
  }

  init(_ run: Ticket.RunRow) {
    id = "run:\(run.key)"
    title = run.title
    detail = run.instance.map { "On \($0.name)" } ?? ""
    key = nil
    target = .run(run)
    nested = true
    mark = run.mark
  }

  init(_ item: LinkedItem, on instance: LinkMember) {
    id = "linked:\(instance.url) \(item.key)"
    title = item.summary
    detail = "On \(instance.name)"
    key = item.shownKey
    target = .linked(item, instance)
  }

  static func working(_ now: LinkedNow) -> [SidebarRow] {
    now.items.filter { $0.status == .running && $0.snoozedUntil == nil }.map { SidebarRow($0, on: now.instance) }
  }

  init(_ project: Project) {
    id = Dashboard.Pin.id(ofProject: project.path)
    title = project.name
    detail = project.path
    key = nil
    target = .project(project)
  }

  init(note: String, in group: String) {
    id = "note:\(group)"
    title = note
    detail = ""
    key = nil
    target = .note
  }

  init(_ need: NeedRow, ticket: Ticket?) {
    id = need.instance == nil ? need.conversation ?? "need:\(need.id)" : "need:\(need.id)"
    title = need.title
    detail = need.subtitle
    key = need.need == .event ? nil : ticket?.shownKey ?? need.ref
    target = .need(need, need.instance == nil ? ticket : nil)
  }

  init(_ pull: GithubPull, nested: Bool = false) {
    id = Self.pullId(pull.repository, pull.number)
    title = pull.title
    detail = pull.statusLabel
    key = "#\(pull.number)"
    target = .pull(pull)
    self.nested = nested
  }

  init(_ stack: PullStackGroup, open: Bool) {
    let count = stack.pulls.count == stack.size ? "\(stack.size)" : "\(stack.pulls.count) of \(stack.size)"

    id = "stack:\(stack.id)"
    title = "Stack \(stack.number.issueReference)"
    detail = "\(count) pull requests"
    key = nil
    target = .stack(stack, open: open)
  }

  init(_ fold: SidebarTarget.Fold, title: String, open: Bool) {
    id = "fold:\(fold.rawValue)"
    self.title = title
    detail = ""
    key = nil
    target = .fold(fold, open: open)
  }

  init(_ dismissal: NeedDismissal) {
    id = "dismissed:\(dismissal.key)"
    title = dismissal.title
    detail = [dismissal.reference, dismissal.shownStatus()].compactMap { $0 }.joined(separator: " · ")
    key = nil
    target = .dismissed(dismissal)
  }

  init(_ cron: CronChat) {
    id = cron.chat.key
    title = cron.name
    detail = [ConversationRow.when(cron.at), cron.runFailed ? "Run failed" : nil, cron.chat.statusLine]
      .compactMap { $0 }.joined(separator: " · ")
    key = ConversationRow.when(cron.at)
    target = .conversation(cron.chat)
    mark = cron.chat.answeredMark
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

  var arranges: Bool {
    switch target {
    case .conversation: !nested
    case .project: true
    default: false
    }
  }

  func shows(_ page: String?) -> Bool { page != nil && (id == page || nested && ticket?.key == page) }

  func open(_ app: AppModel, from place: Place? = nil) {
    switch target {
    case .dismissed(let dismissal): app.restoreNeed(dismissal.key)
    case .need(let need, _) where need.instance != nil: app.openNeed(need)
    case .linked(let item, let instance): app.openLinked(item, on: instance)
    default: if let pages = pages(app, from: place) { SidebarGoing.shared.go(pages) }
    }
  }

  func pages(_ app: AppModel, from place: Place?) -> [Route]? {
    switch (target.page, target) {
    case (.chat(let key), _): app.routes(toConversation: key, from: place)
    case (.linked(let key, _), .need(let need, _)):
      need.instance.flatMap { app.page(ofConversation: key, on: $0) }.map { [$0] }
    case (.linked(let key, let url), _):
      app.group.link?.members.first { $0.url == url }.flatMap { app.page(ofConversation: key, on: $0) }.map { [$0] }
    case (.jira(let key?), .assigned): Place.work.path + [.jiraIssue(key)]
    case (let page, _): page?.routes
    }
  }
}

struct SidebarGroup: Identifiable {
  let id: String
  let title: String
  let rows: [SidebarRow]
  var count: Int?
  var project: String?
  var inside: [Ticket]?
  var isSection = false

  var arranges: Bool { isSection || id == Self.pinned }

  var tally: Tally? {
    arranges ? Tally(inside ?? rows.filter { !$0.nested }.compactMap(\.ticket)) : nil
  }

  var arranged: [String] { rows.filter(\.arranges).map(\.id) }

  struct Tally {
    let waiting: Int
    let working: Int
    let finished: Int

    init(_ chats: [Ticket]) {
      waiting = chats.count { $0.question != nil || [.approval, .blocked].contains($0.status) }
      working = chats.count { $0.status == .running }
      finished = chats.count { $0.unseenCompletion == true }
    }
  }

  static let next = "next"
  static let pinned = "pinned"
  static let projectsHeading = "projects"
  static let snoozed = "snoozed"

  enum Scope {
    case chats
    case work
    case github
    case jira
    case crons
    case other

    init(_ place: Place) {
      self =
        switch place {
        case .home, .chats: .chats
        case .work: .work
        case .github: .github
        case .jira: .jira
        case .bot: .crons
        default: .other
        }
    }

    var conversations: Bool { self != .github && self != .jira && self != .crons }

    func lists(_ section: Dashboard.Section) -> Bool {
      switch self {
      case .chats: section.id == Dashboard.Section.chats
      case .work: section.id != Dashboard.Section.chats
      default: false
      }
    }

    var prompt: String {
      switch self {
      case .github: "Search pull requests"
      case .jira: "Search my tickets"
      case .crons: "Search cron conversations"
      default: "Search conversations"
      }
    }
  }

  static func all(
    _ dashboard: Dashboard?, needs: Needs, scope: Scope, projects: [String]? = nil, linked: [SidebarRow] = [],
    own: [SidebarGroup] = [], unfolded: Set<SidebarTarget.Fold> = [], runs: SidebarRuns = SidebarRuns(),
    open: String? = nil
  ) -> [SidebarGroup] {
    var lists = SidebarLists(dashboard, needs: needs, scope: scope, runs: runs, open: open)
    let events = needs.rows.filter { $0.need == .event }.map { SidebarRow($0, ticket: nil) }
    let needing = lists.fresh(
      needs.rows.filter { $0.need != .event }.map {
        SidebarRow($0, ticket: $0.conversation.flatMap { dashboard?.conversation($0) })
      })
    let needsRows = needsRows(
      needing, dismissed: needs.dismissed.map(SidebarRow.init), unfolded: unfolded)
    let next = events.isEmpty ? [] : [SidebarGroup(id: Self.next, title: "", rows: events)]
    let needsYou =
      needsRows.isEmpty
      ? next
      : next + [SidebarGroup(id: "needs", title: "Needs you", rows: lists.withRuns(needsRows), count: needing.count)]

    guard let dashboard, scope.conversations else { return needsYou + own }

    let working = lists.group("running", "Working", dashboard.running, and: linked)
    let snoozed = lists.group(Self.snoozed, "Snoozed", dashboard.conversations.filter { $0.snoozed != nil })
    let pinned = lists.pinned()
    let own =
      switch scope {
      case .chats: [lists.chats()]
      case .work: lists.work(order: projects) + lists.assigned()
      default: [SidebarGroup]()
      }

    return needsYou + [working, pinned].filter { !$0.rows.isEmpty } + own + [snoozed].filter { !$0.rows.isEmpty }
  }

  private static func needsRows(
    _ needing: [SidebarRow], dismissed: [SidebarRow], unfolded: Set<SidebarTarget.Fold>
  ) -> [SidebarRow] {
    let all = unfolded.contains(.needs)
    var rows = all ? needing : Array(needing.prefix(NeedRow.shownFirst))

    if needing.count > NeedRow.shownFirst {
      rows.append(
        SidebarRow(.needs, title: all ? "Show fewer" : "Show \(needing.count - NeedRow.shownFirst) more", open: all))
    }

    guard !dismissed.isEmpty else { return rows }

    let open = unfolded.contains(.dismissed)

    rows.append(
      SidebarRow(.dismissed, title: open ? "Hide dismissed" : "Show dismissed (\(dismissed.count))", open: open))

    return open ? rows + dismissed : rows
  }
}

private struct SidebarLists {
  private let dashboard: Dashboard?
  private let runs: SidebarRuns
  private let open: String?
  private let folded: Set<String>
  private let scope: SidebarGroup.Scope
  private var shown = Set<String>()

  init(_ dashboard: Dashboard?, needs: Needs, scope: SidebarGroup.Scope, runs: SidebarRuns, open: String?) {
    self.dashboard = dashboard
    self.scope = scope
    self.runs = runs
    self.open = open

    guard let dashboard, scope.conversations else {
      folded = []
      return
    }

    let busy = dashboard.conversations.filter { $0.status == .running || $0.snoozed != nil }.map(\.key)
    let listed =
      needs.rows.compactMap(\.conversation) + busy + dashboard.pinned(among: dashboard.conversations).map(\.key)
      + (dashboard.sections ?? []).filter { scope.lists($0) }.flatMap(\.keys)

    folded = dashboard.runsFolded(under: Set(listed))
  }

  mutating func fresh(_ rows: [SidebarRow]) -> [SidebarRow] {
    rows.filter { !folded.contains($0.id) && shown.insert($0.id).inserted }
  }

  mutating func group(
    _ id: String, _ title: String, _ tickets: [Ticket], and others: [SidebarRow] = []
  ) -> SidebarGroup {
    let rows = fresh(tickets.filter { !$0.isArchived }.map(SidebarRow.init)) + others

    return SidebarGroup(id: id, title: title, rows: withRuns(rows), count: rows.count)
  }

  mutating func pinned() -> SidebarGroup {
    let projects = dashboard?.projects ?? []
    let rows = (dashboard?.pins ?? []).compactMap { pin -> SidebarRow? in
      if let path = pin.path { return projects.first { $0.path == path }.map(SidebarRow.init) }

      guard let item = pin.key.flatMap({ dashboard?.conversation($0) }), !item.isArchived else { return nil }

      return fresh([SidebarRow(item)]).first
    }

    return SidebarGroup(id: SidebarGroup.pinned, title: "Pinned", rows: withRuns(rows), count: rows.count)
  }

  mutating func chats() -> SidebarGroup {
    let keys = dashboard?.section(Dashboard.Section.chats) ?? []
    let rows = section(keys)
    let note = SidebarRow(note: "No chats yet.", in: Dashboard.Section.chats)

    return SidebarGroup(
      id: Dashboard.Section.chats, title: "Chats", rows: keys.isEmpty ? [note] : withRuns(rows),
      count: rows.isEmpty ? nil : rows.count, isSection: true)
  }

  mutating func work(order: [String]?) -> [SidebarGroup] {
    let unsorted = section(dashboard?.section(Dashboard.Section.unsorted) ?? [])
    let projects = projects(order: order)
    let known = dashboard?.projects?.count ?? 0
    let note = SidebarRow(note: "Add a repository to start chats in it.", in: SidebarGroup.projectsHeading)
    let heading = SidebarGroup(
      id: SidebarGroup.projectsHeading, title: "Projects", rows: projects.isEmpty ? [note] : [], count: known)

    return
      (unsorted.isEmpty
      ? []
      : [
        SidebarGroup(id: Dashboard.Section.unsorted, title: "Unsorted", rows: withRuns(unsorted), isSection: true)
      ]) + [heading] + projects
  }

  func assigned() -> [SidebarGroup] {
    guard let jira = dashboard?.jira, jira.panel == true else { return [] }

    let rows = (jira.candidates ?? []).filter { dashboard?.conversation($0.key) == nil }.map(SidebarRow.init)

    return rows.isEmpty ? [] : [SidebarGroup(id: "assigned", title: "Assigned", rows: rows, count: rows.count)]
  }

  func withRuns(_ rows: [SidebarRow]) -> [SidebarRow] {
    guard let dashboard else { return rows }

    return rows.flatMap { row -> [SidebarRow] in
      guard let orchestrator = row.ticket, !orchestrator.isArchived else { return [row] }

      let here = dashboard.runs(of: orchestrator.key)
      let elsewhere = orchestrator.runs ?? []

      guard !here.isEmpty || !elsewhere.isEmpty else { return [row] }

      let unfolded = orchestrator.unfoldsRuns(here, chosen: runs[orchestrator.key], open: open)
      var row = row

      row.runs = SidebarRow.Runs(marks: here.map(\.runMark) + elsewhere.map(\.mark), open: unfolded)

      guard unfolded else { return [row] }

      return [row] + here.map { SidebarRow(run: $0, listed: shown.contains($0.key)) } + elsewhere.map(SidebarRow.init)
    }
  }

  private mutating func section(_ keys: [String]) -> [SidebarRow] {
    fresh(keys.compactMap { dashboard?.conversation($0) }.filter { !$0.isArchived }.map(SidebarRow.init))
  }

  private mutating func projects(order: [String]?) -> [SidebarGroup] {
    let known = SidebarGroup.ordered(dashboard?.projects ?? [], by: order)
    let paths = Set(known.map(\.path))
    let others = (dashboard?.sections ?? []).compactMap(\.project).filter { !paths.contains($0) }.map(Project.init)

    return (known + others).compactMap { project in
      let section = dashboard?.sections?.first { $0.project == project.path }
      let keys = section?.keys ?? []
      let rows = self.section(keys)
      let inside = keys.compactMap { dashboard?.conversation($0) }.filter { !$0.isArchived }

      guard paths.contains(project.path) || !rows.isEmpty else { return nil }

      return SidebarGroup(
        id: section?.id ?? "project:\(project.path)", title: project.name, rows: withRuns(rows),
        project: project.path, inside: inside, isSection: true)
    }
  }
}

extension SidebarGroup {
  fileprivate static func ordered(_ known: [Project], by order: [String]?) -> [Project] {
    guard let order else { return known }

    return known.enumerated()
      .sorted {
        (order.firstIndex(of: $0.element.path) ?? .max, $0.offset)
          < (order.firstIndex(of: $1.element.path) ?? .max, $1.offset)
      }
      .map(\.element)
  }
}
