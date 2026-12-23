public enum SidebarTarget: Sendable, Hashable {
  public enum Fold: String, Sendable {
    case needs, dismissed, archived
  }

  case conversation(Ticket)
  case linked(LinkedItem, LinkMember)
  case run(Ticket.RunRow)
  case project(Project)
  case need(NeedRow, Ticket?)
  case pull(GithubPull)
  case issue(JiraIssue, stage: String)
  case assigned(Dashboard.JiraState.Candidate)
  case dismissed(NeedDismissal)
  case stack(PullStackGroup, open: Bool)
  case fold(Fold, open: Bool)
  case note

  public var page: DeepLink? {
    switch self {
    case .conversation(let ticket): .chat(ticket.key)
    case .linked(let item, let instance): .linked(item.key, instance: instance.url)
    case .run(let run):
      run.instance.flatMap { place in
        place.key.map { place.machine.isEmpty ? .chat($0) : .linked($0, instance: place.machine) }
      }
    case .need(let need, _): need.pageHere
    case .pull(let pull): .pull(repository: pull.repository, number: pull.number)
    case .issue(let issue, _): .jira(issue.key)
    case .assigned(let candidate): .jira(candidate.key)
    case .dismissed, .stack, .fold, .project, .note: nil
    }
  }
}

extension NeedRow {
  fileprivate var pageHere: DeepLink? {
    guard conversation == nil, let instance else { return link }

    return linkedKey.map { .linked($0, instance: instance.url) }
  }
}
