import SwiftUI
import VisorKit

struct PullChecksSummary: View {
  let detail: GithubPullDetail

  var body: some View {
    let states = Dictionary(grouping: detail.checks, by: \.state).sorted { $0.key.order < $1.key.order }
    let overall = detail.pull.checks

    return HStack(spacing: 10) {
      CheckMark(state: overall)
      Text("Checks").font(.mono(14)).foregroundStyle(Palette.text)
      Spacer()
      Text(states.map { "\($0.value.count) \($0.key.runLabel.lowercased())" }.joined(separator: " · "))
        .font(.mono(12)).foregroundStyle(overall == .failed ? Palette.red : Palette.dim)
    }
  }
}

struct PullCheckRows: View {
  @Environment(\.openURL) private var openURL
  let repository: String
  let checks: [GithubCheck]

  var body: some View {
    ForEach(GithubCheck.byWorkflow(checks), id: \.workflow) { group in
      ForEach(group.checks) { check in
        if let run = check.runId {
          NavigationLink(value: Route.run(repository, run)) {
            HStack {
              PullCheckRow(check: check, workflow: group.workflow)
              Spacer()
              RowChevron()
            }
          }
          .buttonStyle(CardRowStyle())
        } else if let link = check.url.flatMap(URL.init(string:)) {
          Button {
            openURL(link)
          } label: {
            HStack {
              PullCheckRow(check: check, workflow: group.workflow)
              Spacer()
              Image(systemName: "arrow.up.right").font(.caption).foregroundStyle(Palette.dim)
            }
          }
          .buttonStyle(CardRowStyle())
        } else {
          PullCheckRow(check: check, workflow: group.workflow).cardRowSurface()
        }
      }
    }
  }
}

private struct PullCheckRow: View {
  let check: GithubCheck
  let workflow: String

  var body: some View {
    HStack(spacing: 10) {
      CheckMark(state: check.state)
      VStack(alignment: .leading, spacing: 1) {
        Text(check.name).foregroundStyle(Palette.text)
        Text(workflow).font(.caption).foregroundStyle(Palette.dim)
      }
    }
    .padding(.leading, 12)
  }
}
