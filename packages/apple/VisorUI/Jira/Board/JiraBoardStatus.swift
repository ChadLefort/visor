import SwiftUI
import VisorKit

struct JiraBoardStatus: View {
  @Environment(AppModel.self) private var app
  let page: JiraBoardPage
  let showsBoard: Bool
  let backlog: Bool
  let settings: String

  var body: some View {
    if let reading = page.reading(app), reading.issues.value == nil {
      ResourceStatus(resource: reading.issues, failure: "Can't read Jira", ghosted: true)
    } else if page.reading(app) == nil {
      ResourceStatus(resource: app.queries[SettingsService.snapshot], failure: "Can't read Jira", ghosted: true)
    } else if showsBoard, let board = page.board(app),
      page.shownColumns(board, cards: page.cards(board, app), backlog: backlog).allSatisfy(\.issues.isEmpty)
    {
      ContentUnavailableView(
        "Nothing here", systemImage: "rectangle.split.3x1",
        description: Text(
          page.narrowing.text.isEmpty && !page.narrowing.narrows
            ? "The board has no issues to show. Settings, \(settings) shows whether Jira is connected."
            : "Nothing on the board matches."))
    }
  }
}

extension View {
  func jiraMoveDialog(_ page: JiraBoardPage, in app: AppModel) -> some View {
    let drag = page.drag

    return confirmationDialog(
      drag.choice.map { "Move \($0.issue.key) to" } ?? "", isPresented: drag.choosing, titleVisibility: .visible,
      // oxlint-disable-next-line visor/comments -- SwiftUI redraws only for what a body reads, and the binding alone wouldn't open the dialog as the drag ends
      presenting: drag.asking ? drag.choice : nil
    ) { choice in
      ForEach(choice.moves) { move in
        Button(move.status) { Task { await page.take(move, for: choice.issue, noting: choice.column, app: app) } }
      }
    }
  }
}
