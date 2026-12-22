import Observation
import SwiftUI
import VisorKit

@Observable
final class GithubList {
  enum Tab: String, CaseIterable {
    case mine = "Your PRs"
    case review = "Reviews"
    case all = "All"
    case actions = "Actions"
  }

  var tab = Tab.mine
  var filter = ""
  var narrowing = GithubListFilter()
  func overviewRead(_ queries: QueryStore) -> Cached<GithubOverview> { queries[GitHubService.overview] }
  func runsRead(_ queries: QueryStore) -> Cached<[GithubRun]> { queries[GitHubService.runs] }

  private func historyRead(_ state: PullState, _ queries: QueryStore) -> Cached<GithubPulls> {
    queries[GitHubService.pulls(state)]
  }

  private func everyHistoryRead(_ state: PullState, _ queries: QueryStore) -> Cached<[GithubPull]> {
    queries[GitHubService.everyPull(state)]
  }

  func pulls(_ queries: QueryStore) -> GithubPulls? { overviewRead(queries).value?.open }
  func every(_ queries: QueryStore) -> [GithubPull]? { overviewRead(queries).value?.every }
  func merged(_ queries: QueryStore) -> GithubPulls? { overviewRead(queries).value?.merged }
  func runs(_ queries: QueryStore) -> [GithubRun]? { runsRead(queries).value }

  func loading(_ queries: QueryStore) -> Bool {
    tab == .actions ? runsRead(queries).loading : overviewRead(queries).loading
  }

  func label(_ tab: Tab, _ queries: QueryStore) -> String {
    switch tab {
    case .mine: pulls(queries).map { "\(tab.rawValue) \($0.authored.count)" } ?? tab.rawValue
    case .review: pulls(queries).map { "\(tab.rawValue) \($0.reviewing.count)" } ?? tab.rawValue
    case .all: every(queries).map { "\(tab.rawValue) \($0.count)" } ?? tab.rawValue
    case .actions: tab.rawValue
    }
  }

  private var ownerView: Bool { tab == .mine || tab == .all }

  var chosenHistory: [PullState] { ownerView ? narrowing.history : [] }

  var historyKey: String { "\(tab.rawValue) \(chosenHistory.map(\.rawValue))" }

  func historyLoaded(_ state: PullState, _ queries: QueryStore) -> Bool {
    tab == .all ? everyHistoryRead(state, queries).value != nil : historyRead(state, queries).value != nil
  }

  func historyProblem(_ queries: QueryStore) -> String? {
    chosenHistory.lazy.compactMap {
      self.tab == .all ? self.everyHistoryRead($0, queries).problem : self.historyRead($0, queries).problem
    }
    .first
  }

  func loaded(_ queries: QueryStore) -> Bool {
    tab == .actions
      ? runs(queries) != nil
      : (tab == .all ? every(queries) != nil : pulls(queries) != nil)
        && chosenHistory.allSatisfy { historyLoaded($0, queries) }
  }

  func empty(_ queries: QueryStore) -> Bool {
    tab == .actions ? narrowedRuns(queries).shown.isEmpty : narrowedPulls(queries).shown.isEmpty
  }

  var narrowed: Bool { !filter.isEmpty || narrowing.narrows }

  var emptyNote: String {
    !filter.isEmpty
      ? "Nothing matches “\(filter)”."
      : narrowing.narrows
        ? "Nothing matches these filters."
        : tab == .actions
          ? "No runs you triggered in the repositories of your open pull requests."
          : "Nothing open here right now."
  }

  private func source(_ queries: QueryStore) -> [GithubPull] {
    switch tab {
    case .review: pulls(queries)?.reviewing ?? []
    case .all: ((every(queries) ?? []) + chosenHistory.flatMap { everyHistoryRead($0, queries).value ?? [] }).unique
    default:
      ((pulls(queries)?.authored ?? []) + chosenHistory.flatMap { historyRead($0, queries).value?.authored ?? [] })
        .unique
    }
  }

  private var pullFilters: [ListFilter<GithubPull>] {
    tab == .review ? GithubFilters.review : GithubFilters.authored + GithubFilters.history
  }

  func narrowedPulls(_ queries: QueryStore) -> GithubListFilter.Narrowed<GithubPull> {
    let typed = filter.trimmingCharacters(in: .whitespaces)
    let source = source(queries)
    let matching =
      typed.isEmpty
      ? source
      : source.filter { pull in
        ([pull.title, pull.repository, pull.branch, pull.number.issueReference] + pull.labels.map(\.name))
          .contains { $0.localizedStandardContains(typed) }
      }

    return narrowing.narrow(matching, by: pullFilters, repository: \.repository, labels: { $0.labels.map(\.name) })
  }

  func narrowedRuns(_ queries: QueryStore) -> GithubListFilter.Narrowed<GithubRun> {
    let typed = filter.trimmingCharacters(in: .whitespaces)
    let matching = (runs(queries) ?? []).filter { run in
      typed.isEmpty
        || [run.title, run.workflow, run.repository, run.branch].contains { $0.localizedStandardContains(typed) }
    }

    return narrowing.narrow(matching, by: GithubFilters.runs, repository: \.repository, workflow: { $0.workflow })
  }

  func runsByRepository(_ queries: QueryStore) -> [(repository: String, runs: [GithubRun])] {
    var order: [String] = []
    var groups: [String: [GithubRun]] = [:]

    for run in narrowedRuns(queries).shown.sorted(by: { $0.created > $1.created }) {
      if groups[run.repository] == nil { order.append(run.repository) }

      groups[run.repository, default: []].append(run)
    }

    return order.map { ($0, groups[$0] ?? []) }
  }

  func filterMenu(_ queries: QueryStore) -> GithubFilterMenu {
    if tab == .actions {
      let narrowed = narrowedRuns(queries)

      return GithubFilterMenu(
        filter: Bindable(self).narrowing,
        choices: GithubFilters.runs.map {
          GithubFilterMenu.Choice(id: $0.id, label: $0.label, count: narrowed.counts[$0.id])
        },
        repositories: narrowed.repositories, labels: [], workflows: narrowed.workflows)
    }

    let narrowed = narrowedPulls(queries)

    return GithubFilterMenu(
      filter: Bindable(self).narrowing,
      choices: pullFilters.map { filter in
        let unread =
          PullState(rawValue: filter.id).map { !chosenHistory.contains($0) || !historyLoaded($0, queries) } ?? false

        return GithubFilterMenu.Choice(
          id: filter.id, label: filter.label, count: unread ? nil : narrowed.counts[filter.id])
      },
      repositories: narrowed.repositories, labels: narrowed.labels, workflows: [])
  }

  func tabChanged() {
    let kept = Set(GithubFilters.history.map(\.id))

    narrowing.show = ownerView ? narrowing.show.intersection(kept) : []
    narrowing.labels = []
    narrowing.workflows = []
  }

  func watch(_ queries: QueryStore, in window: WindowVisibility = .always) async {
    let history = chosenHistory.map {
      tab == .all ? everyHistoryRead($0, queries).watch : historyRead($0, queries).watch
    }

    await withTaskGroup(of: Void.self) { group in
      group.addTask { await self.overviewRead(queries).watch(seen: window.seen) }

      if tab == .actions { group.addTask { await self.runsRead(queries).watch(seen: window.seen) } }

      for watch in history { group.addTask { await watch(window.seen) } }
    }
  }

  func refresh(_ queries: QueryStore) async {
    async let pulls: Void = overviewRead(queries).refresh()
    async let runs: Void = runsRead(queries).refresh()

    _ = await (pulls, runs)
  }
}
