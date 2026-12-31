import SwiftUI
import VisorKit

struct LinkedItems {
  let app: AppModel
  let model: ConversationModel
  let ticket: Ticket
  let external: TicketLinks?
  let planning: LinkedPlanning?
  let board: JiraBoardModel
  let openURL: OpenURLAction

  var count: Int { jiraKeys.count + ticket.pulls.count + todos.count + events.count + (vmFolder == nil ? 0 : 1) }

  var todos: [LinkTodo] { ticket.isChat ? planning?.todos ?? [] : [] }
  var events: [PlanningEvent] { ticket.isChat ? planning?.events ?? [] : [] }
  var vmFolder: String? { model.instance == nil ? ticket.vmFolder : nil }

  var jiraKeys: [String] {
    if ticket.isChat { return ticket.chatTickets.map(\.key) }

    return external?.jira.available != nil || ticket.source == "jira" ? [ticket.key] : []
  }

  var shownPull: PullRequest? { ticket.pullRequest ?? ticket.pulls.last }

  var reads: String { "\(ticket.key) \(jiraKeys) \(ticket.pulls.map(\.url)) \(ticket.updatedAt)" }

  func load() async {
    let issues = jiraKeys.compactMap { cell(JiraService.issue($0)) }
    let pulls = ticket.pulls.compactMap { pull in pullQuery(pull.url).flatMap { cell($0) } }

    await withTaskGroup(of: Void.self) { group in
      for issue in issues { group.addTask { await issue.load() } }
      for pull in pulls { group.addTask { await pull.load() } }
    }
  }

  func issue(_ key: String) -> JiraIssue? { cell(JiraService.issue(key))?.value?.issue }
  func detail(_ pull: PullRequest) -> GithubPullDetail? { pullQuery(pull.url).flatMap { cell($0)?.value } }

  func status(_ issue: JiraIssue) -> LinkedStatus {
    LinkedStatus(
      label: issue.status, color: Palette.stage(board.stage(issue.status, issue.statusCategory, app.queries)))
  }

  func status(_ pull: GithubPull) -> LinkedStatus {
    LinkedStatus(label: pull.statusLabel, color: Palette.stage(pull.stage))
  }

  func jiraURL(_ key: String) -> URL? {
    ticket.isChat ? external?.linkedJira?[key]?.available : external?.jira.available
  }

  func openTicket(_ key: String) {
    if model.instance == nil { app.path.append(.jiraIssue(key)) } else if let url = jiraURL(key) { openURL(url) }
  }

  func page(_ pull: PullRequest) -> Route? {
    TicketPages(ticket: ticket, external: external, inApp: model.instance == nil).pull(pull.url)
  }

  func open(_ pull: PullRequest) {
    if let page = page(pull) {
      app.path.append(page)
    } else if let url = URL(string: pull.url) {
      openURL(url)
    }
  }

  func refresh(_ pull: PullRequest) async { await pullQuery(pull.url).flatMap { cell($0) }?.refresh() }

  private func cell<Value>(_ query: Query<Value>) -> Cached<Value>? {
    model.client.map { app.queries(for: $0)[query] }
  }

  private func pullQuery(_ url: String) -> Query<GithubPullDetail>? {
    PullRequestURL.parts(url).map { GitHubService.pull("\($0.owner)/\($0.name)", $0.number) }
  }
}

struct LinkedStatus {
  let label: String
  let color: Color
}

enum LinkedSheet: Identifiable {
  case menu, checks, picker, vm

  var id: Self { self }
}
