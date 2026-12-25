import SwiftUI

struct JiraIssueGhost: View {
  let key: String

  var body: some View {
    DetailPage {
      JiraIssueCrumbs(key: key)

      DetailHeading(title: GhostSamples.line(0)) { Text("To Do  Story  \(key)  updated an hour ago").lineLimit(1) }
        .ghost(0, label: "Loading \(key)")
    } main: {
      BoardCard(symbol: nil, title: "Description") {
        VStack(alignment: .leading, spacing: Space.xs) {
          Text(GhostSamples.line(1) + " " + GhostSamples.line(3))
          Text(GhostSamples.line(4))
        }
        .font(.system(size: 15))
        .lineLimit(1)
        .ghost(1)
        .cardBlock()
      }

      JiraCommentsHeading().padding(.top, Space.xs)
      FeedCardGhost(action: "commented", wave: 2)
    } aside: {
      BoardCard(symbol: nil, title: "Details") {
        VStack(alignment: .leading, spacing: Space.xs) {
          JiraFact("Assignee", person: true) { Text("Someone here") }.ghost(3)
          JiraFact("Reporter", person: true) { Text("Someone else") }.ghost(4)
          JiraFact("Priority") { Text("Medium") }.ghost(5)
          JiraFact("Created") { Text("an hour ago") }.ghost(6)
        }
      }

      BoardCard(symbol: nil, title: "Pull requests") { BoardCardGhostRows(count: 1, wave: 7) }
    }
  }
}

struct JiraIssueCrumbs: View {
  @Environment(AppModel.self) private var app
  let key: String

  var body: some View {
    PageCrumbs(root: "Jira", open: { app.show(Place.jira.path) }, current: Text(key).font(.mono(14)))
  }
}
