import SwiftUI
import VisorKit

struct JiraMoves: View {
  @Environment(AppModel.self) private var app
  let key: String
  let status: String
  let board: JiraBoardModel
  let moved: () async -> Void
  private var transitions: Cached<[JiraTransition]> { app.queries[JiraService.transitions(of: key)] }
  @State private var moving: String?
  @State private var keyed: String?

  private var moves: [JiraTransition]? { transitions.value?.filter { $0.status != status } }

  var body: some View {
    PopoverPanel {
      PopoverHeading("Move \(key)", note: status)

      if let moves {
        if moves.isEmpty { PopoverNote("No other statuses from here.") }

        ForEach(moves) { move in
          PopoverRow(move.status, detail: note(move), highlighted: keyed == move.id) {
            Task { await take(move) }
          } lead: {
            Circle().fill(Palette.stage(board.stage(move.status, move.statusCategory, app.queries))).frame(
              width: 9, height: 9)
          } trailing: {
            if moving == move.id { LoadingRing(size: .small) }
          }
          .disabled(moving != nil)
        }
      } else {
        PopoverNote(transitions.problem ?? "Reading where \(key) can move…")
      }
    }
    .popoverKeys(moves?.map(\.id) ?? [], highlighted: $keyed) { id in
      if let move = moves?.first(where: { $0.id == id }) { Task { await take(move) } }
    }
    .task { await transitions.watch() }
  }

  private func note(_ move: JiraTransition) -> String? {
    move.name != move.status && move.name != "Move to \(move.status)" ? move.name : nil
  }

  private func take(_ move: JiraTransition) async {
    moving = move.id

    defer { moving = nil }

    let shown = board.issueQueries(app.queries).map { [$0.issues, $0.subtasks] } ?? []
    let done: Void? = await app.attempt(
      "Couldn't move \(key) to \(move.status)", JiraService.move(key, by: move, shown: shown))

    if done != nil { await moved() }
  }
}

struct JiraMoveAnchor<Content: View>: View {
  let issue: JiraIssue
  let board: JiraBoardModel
  let moved: () async -> Void
  @ViewBuilder let content: (_ move: @escaping () -> Void) -> Content
  @State private var open = false

  var body: some View {
    content { open = true }
      .anchoredPopover(isPresented: $open, arrowEdge: .trailing) {
        JiraMoves(key: issue.key, status: issue.status, board: board) {
          open = false
          await moved()
        }
      }
  }
}
