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
  let pullsRead = Resource<GithubPulls>()
  let everyRead = Resource<[GithubPull]>()
  let runsRead = Resource<[GithubRun]>()
  private let historyRead = [PullState.merged: Resource<GithubPulls>(), .closed: Resource<GithubPulls>()]
  private let everyHistoryRead = [PullState.merged: Resource<[GithubPull]>(), .closed: Resource<[GithubPull]>()]

  var pulls: GithubPulls? { pullsRead.value }
  var every: [GithubPull]? { everyRead.value }
  var runs: [GithubRun]? { runsRead.value }

  var loading: Bool { tab == .actions ? runsRead.loading : tab == .all ? everyRead.loading : pullsRead.loading }

  func label(_ tab: Tab) -> String {
    switch tab {
    case .mine: pulls.map { "\(tab.rawValue) \($0.authored.count)" } ?? tab.rawValue
    case .review: pulls.map { "\(tab.rawValue) \($0.reviewing.count)" } ?? tab.rawValue
    case .all: every.map { "\(tab.rawValue) \($0.count)" } ?? tab.rawValue
    case .actions: tab.rawValue
    }
  }

  private var ownerView: Bool { tab == .mine || tab == .all }

  var chosenHistory: [PullState] { ownerView ? narrowing.history : [] }

  var historyKey: String { "\(tab.rawValue) \(chosenHistory.map(\.rawValue))" }

  func historyLoaded(_ state: PullState) -> Bool {
    tab == .all ? everyHistoryRead[state]?.value != nil : historyRead[state]?.value != nil
  }

  var historyProblem: String? {
    chosenHistory.lazy.compactMap {
      self.tab == .all ? self.everyHistoryRead[$0]?.problem : self.historyRead[$0]?.problem
    }
    .first
  }

  var loaded: Bool {
    tab == .actions
      ? runs != nil : (tab == .all ? every != nil : pulls != nil) && chosenHistory.allSatisfy(historyLoaded)
  }

  var empty: Bool { tab == .actions ? narrowedRuns.shown.isEmpty : narrowedPulls.shown.isEmpty }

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

  private var source: [GithubPull] {
    switch tab {
    case .review: pulls?.reviewing ?? []
    case .all: ((every ?? []) + chosenHistory.flatMap { everyHistoryRead[$0]?.value ?? [] }).unique
    default: ((pulls?.authored ?? []) + chosenHistory.flatMap { historyRead[$0]?.value?.authored ?? [] }).unique
    }
  }

  private var pullFilters: [ListFilter<GithubPull>] {
    tab == .review ? GithubFilters.review : GithubFilters.authored + GithubFilters.history
  }

  var narrowedPulls: GithubListFilter.Narrowed<GithubPull> {
    let typed = filter.trimmingCharacters(in: .whitespaces)
    let matching =
      typed.isEmpty
      ? source
      : source.filter { pull in
        ([pull.title, pull.repository, pull.branch, pull.number.issueReference] + pull.labels.map(\.name))
          .contains { $0.localizedStandardContains(typed) }
      }

    return narrowing.narrow(matching, by: pullFilters, repository: \.repository, labels: { $0.labels.map(\.name) })
  }

  var narrowedRuns: GithubListFilter.Narrowed<GithubRun> {
    let typed = filter.trimmingCharacters(in: .whitespaces)
    let matching = (runs ?? []).filter { run in
      typed.isEmpty
        || [run.title, run.workflow, run.repository, run.branch].contains { $0.localizedStandardContains(typed) }
    }

    return narrowing.narrow(matching, by: GithubFilters.runs, repository: \.repository, workflow: { $0.workflow })
  }

  var runsByRepository: [(repository: String, runs: [GithubRun])] {
    var order: [String] = []
    var groups: [String: [GithubRun]] = [:]

    for run in narrowedRuns.shown.sorted(by: { $0.created > $1.created }) {
      if groups[run.repository] == nil { order.append(run.repository) }

      groups[run.repository, default: []].append(run)
    }

    return order.map { ($0, groups[$0] ?? []) }
  }

  var filterMenu: GithubFilterMenu {
    if tab == .actions {
      let narrowed = narrowedRuns

      return GithubFilterMenu(
        filter: Bindable(self).narrowing,
        choices: GithubFilters.runs.map {
          GithubFilterMenu.Choice(id: $0.id, label: $0.label, count: narrowed.counts[$0.id])
        },
        repositories: narrowed.repositories, labels: [], workflows: narrowed.workflows)
    }

    let narrowed = narrowedPulls

    return GithubFilterMenu(
      filter: Bindable(self).narrowing,
      choices: pullFilters.map { filter in
        let unread = PullState(rawValue: filter.id).map { !chosenHistory.contains($0) || !historyLoaded($0) } ?? false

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

  func load(_ app: AppModel) async {
    async let own: Void = pullsRead.load(app.client) { try await $0.githubPulls() }
    async let every: Void = everyRead.load(app.client) { try await $0.everyGithubPull() }
    async let history: Void = loadHistory(app, onlyUnread: false)

    _ = await (own, every, history)

    if tab == .actions { await loadRuns(app) }
  }

  func loadHistory(_ app: AppModel, onlyUnread: Bool) async {
    for state in chosenHistory {
      if tab == .all, let read = everyHistoryRead[state], !onlyUnread || read.value == nil {
        await read.load(app.client) { try await $0.everyGithubPull(state) }
      } else if tab == .mine, let read = historyRead[state], !onlyUnread || read.value == nil {
        await read.load(app.client) { try await $0.githubPulls(state) }
      }
    }
  }

  func loadRuns(_ app: AppModel) async {
    await runsRead.load(app.client) { try await $0.githubRuns() }
  }
}
