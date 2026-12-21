import Foundation
import Observation
import VisorKit

@Observable
final class SidebarReads {
  let jira = JiraBoardModel()

  func overview(_ queries: QueryStore) -> Cached<GithubOverview> { queries[GitHubService.overview] }

  func issues(_ queries: QueryStore) -> Cached<[JiraIssue]>? { jira.issueQueries(queries).map { queries[$0.issues] } }

  func watch(_ scope: SidebarGroup.Scope, _ queries: QueryStore) async {
    switch scope {
    case .github: await overview(queries).watch()
    case .jira:
      await queries[SettingsService.snapshot].load()
      await issues(queries)?.watch()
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
