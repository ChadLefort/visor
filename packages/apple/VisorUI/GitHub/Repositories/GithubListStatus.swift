import SwiftUI
import VisorKit

struct GithubListStatus: View {
  @Environment(AppModel.self) private var app
  let list: GithubList

  var body: some View {
    if !list.loaded(app.queries) {
      if list.tab == .actions {
        ResourceStatus(resource: list.runsRead(app.queries), failure: "Can't read GitHub", ghosted: true)
      } else {
        ResourceStatus(resource: list.overviewRead(app.queries), failure: "Can't read GitHub", ghosted: true)
      }
    } else if list.empty(app.queries) {
      ContentUnavailableView(
        list.narrowed ? "Nothing matches" : "Nothing here",
        systemImage: list.tab == .actions ? "play.circle" : "arrow.triangle.pull",
        description: Text(list.emptyNote))
    }
  }
}

struct GithubHistoryNote: View {
  @Environment(AppModel.self) private var app
  let list: GithubList

  var body: some View {
    let names = list.chosenHistory.map(\.rawValue).joined(separator: " and ")
    let problem = list.historyProblem(app.queries)

    Text(
      problem.map { "Can't read \(names) pull requests: \($0)" }
        ?? "The most recently updated \(names) pull requests."
    )
    .foregroundStyle(problem == nil ? Palette.dim : Palette.red)
  }
}
