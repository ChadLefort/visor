import SwiftUI
import VisorKit

struct JiraIssueGhost: View {
  @Environment(AppModel.self) private var app
  @State private var board = JiraBoardModel()
  let key: String

  var body: some View {
    let listed = listed

    DetailPage {
      JiraIssueCrumbs(key: key)

      if let listed {
        JiraIssueHeading(issue: listed, board: board) {
          RefreshButton {}
          JiraLink(issue: listed)
        }
        .allowsHitTesting(false)
      } else {
        DetailHeading(title: GhostSamples.line(0)) {
          Text("To Do  Story  \(key)  updated an hour ago").lineLimit(1)
        }
        .ghost()
      }
    } main: {
      BoardCard(symbol: nil, title: "Description") {
        VStack(alignment: .leading, spacing: Space.xs) {
          Text(GhostSamples.line(1) + " " + GhostSamples.line(3))
          Text(GhostSamples.line(4))
        }
        .font(.system(size: 15))
        .lineLimit(1)
        .ghost(1, label: "Loading \(key)")
        .cardBlock()
      }

      JiraCommentsHeading().padding(.top, Space.xs)
      FeedCardGhost(action: "commented", wave: 2)
    } aside: {
      BoardCard(symbol: nil, title: "Details") {
        VStack(alignment: .leading, spacing: Space.xs) {
          JiraFact("Assignee", person: true) { Text("Someone here") }.ghost(3)
          JiraFact("Reporter", person: true) { Text("Someone else") }.ghost(4)
          if listed?.priority.isEmpty != true { JiraFact("Priority") { Text("Medium") }.ghost(5) }
          if let parent = listed?.parent { JiraFact("Parent") { Text("\(parent.key) · \(parent.summary)") }.ghost(5) }
          JiraFact("Created") { Text("an hour ago") }.ghost(6)
        }
      }

      BoardCard(symbol: nil, title: "Pull requests") { BoardCardGhostRows(count: 1, wave: 7) }
    }
  }

  private var listed: JiraIssue? {
    if let detail = app.queries[JiraService.issue(key)].value { return detail.issue }

    return board.issueQueries(app.queries).flatMap { lists in
      ((app.queries[lists.issues].value ?? []) + (app.queries[lists.subtasks].value ?? [])).first { $0.key == key }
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
