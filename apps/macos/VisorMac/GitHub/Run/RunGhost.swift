import SwiftUI
import VisorKit

struct RunGhost: View {
  let repository: String
  let id: Int

  var body: some View {
    ScrollView {
      VStack(alignment: .leading, spacing: DesktopPage.gap) {
        RunCrumbs(repository: repository, id: id)
        RunDetailGhost(repository: repository, id: id)
      }
      .detailColumn()
    }
    .scrollIndicators(.never)
    .scrollEdgeFades()
  }
}

struct RunDetailGhost: View {
  @Environment(AppModel.self) private var app
  let repository: String
  let id: Int

  var body: some View {
    let listed = app.queries[GitHubService.runs].value?.first { $0.repository == repository && $0.id == id }

    if let listed {
      RunHeading(run: listed) {}.allowsHitTesting(false)
    } else {
      DetailHeading(title: "Move the checkout copy") {
        Text("In progress  Preview  ghost-branch  push  an hour ago").lineLimit(1)
      }
      .ghost()
    }

    RunJobsGhost()
  }
}

struct RunCrumbs: View {
  @Environment(\.dismiss) private var dismiss
  let repository: String
  let id: Int

  var body: some View {
    PageCrumbs(
      root: "Actions", open: { dismiss() }, middle: Text(repository).font(.mono(.row)),
      current: Text("Run \(String(id))")
    )
  }
}
