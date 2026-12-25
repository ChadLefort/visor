import SwiftUI

struct RunGhost: View {
  let repository: String
  let id: Int

  var body: some View {
    ScrollView {
      VStack(alignment: .leading, spacing: DesktopPage.gap) {
        RunCrumbs(repository: repository, id: id)
        RunDetailGhost()
      }
      .detailColumn()
    }
    .scrollIndicators(.never)
    .scrollEdgeFades()
  }
}

struct RunDetailGhost: View {
  var body: some View {
    DetailHeading(title: "Move the checkout copy") {
      Text("In progress  Preview  ghost-branch  push  an hour ago").lineLimit(1)
    }
    .ghost()
    RunJobsGhost()
  }
}

struct RunCrumbs: View {
  @Environment(\.dismiss) private var dismiss
  let repository: String
  let id: Int

  var body: some View {
    PageCrumbs(
      root: "Actions", open: { dismiss() }, middle: Text(repository).font(.mono(14)), current: Text("Run \(String(id))")
    )
  }
}
