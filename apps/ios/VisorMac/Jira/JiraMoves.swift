import SwiftUI
import VisorKit

struct JiraMoves: View {
  @Environment(AppModel.self) private var app
  let key: String
  let status: String
  let board: JiraBoardModel
  let moved: () async -> Void
  @State private var transitions = Resource<[JiraTransition]>()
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
            Circle().fill(Palette.stage(board.stage(move.status, move.statusCategory))).frame(width: 9, height: 9)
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
    .task { await transitions.load(app.client) { try await $0.transitions(of: key) } }
  }

  private func note(_ move: JiraTransition) -> String? {
    move.name != move.status && move.name != "Move to \(move.status)" ? move.name : nil
  }

  private func take(_ move: JiraTransition) async {
    moving = move.id

    defer { moving = nil }

    let done: Void? = await app.attempt("Couldn't move \(key) to \(move.status)") { try await $0.move(key, by: move) }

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
      .popover(isPresented: $open, arrowEdge: .trailing) {
        JiraMoves(key: issue.key, status: issue.status, board: board) {
          open = false
          await moved()
        }
      }
  }
}
