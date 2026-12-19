import Foundation
import Observation
import VisorKit

@Observable
final class SidebarReads {
  let pulls = Resource<GithubPulls>()
  let issues = Resource<[JiraIssue]>()
  let jira = JiraBoardModel()

  func load(_ scope: SidebarGroup.Scope, client: VisorClient?) async {
    switch scope {
    case .github: await pulls.load(client) { try await $0.githubPulls() }
    case .jira: await issues.load(client) { [jira] in try await jira.loadIssues($0).issues }
    default: break
    }
  }
}

extension SidebarGroup {
  func matching(_ query: String) -> SidebarGroup {
    let term = query.trimmingCharacters(in: .whitespaces)

    guard !term.isEmpty else { return self }

    return SidebarGroup(
      id: id, title: title,
      rows: rows.filter { $0.title.localizedStandardContains(term) || $0.detail.localizedStandardContains(term) },
      counted: counted, project: project, heads: heads, count: count, isSection: isSection)
  }
}
