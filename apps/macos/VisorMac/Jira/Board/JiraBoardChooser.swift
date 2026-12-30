import SwiftUI
import VisorKit

struct JiraBoardChooser: View {
  @Environment(AppModel.self) private var app
  let current: Int?
  let saved: JiraBoards?
  let pick: (Int) -> Void
  let changed: () async -> Void
  @State private var boards = JiraBoardSearch()
  @State private var keyed: String?

  private var defaultId: Int? { saved?.defaultId }
  private var opened: [JiraBoardSummary] { boards.opened(saved) }

  private var groups: [(title: String, note: String?, boards: [JiraBoardSummary])] {
    let saved = opened.isEmpty ? [] : [(title: "Saved", note: String?.none, boards: opened)]

    return saved + JiraBoardList.grouped(boards.shown).map { ($0.name, $0.key, $0.boards) }
  }

  private var rows: [(id: String, board: JiraBoardSummary)] {
    groups.flatMap { group in group.boards.map { (Self.row($0, in: group.title), $0) } }
  }

  private static func row(_ board: JiraBoardSummary, in group: String) -> String { "\(group):\(board.id)" }

  var body: some View {
    VStack(spacing: 0) {
      PopoverSearchField(prompt: "Find a board", text: $boards.query, width: PopoverWidth.rich)
        .onSubmit {
          if let first = groups.first?.boards.first { choose(first) }
        }

      PopoverPanel(width: PopoverWidth.rich) {
        if !boards.failed.isEmpty {
          Label(
            "Couldn't read \(boards.failed.joined(separator: ", ")) again.",
            systemImage: "exclamationmark.triangle.fill"
          )
          .font(.desk(.body)).foregroundStyle(Palette.red).padding(Space.sm)
        }

        if let problem = status { PopoverNote(problem) }

        ForEach(Array(groups.enumerated()), id: \.offset) { index, group in
          if index > 0 { PopoverSeparator() }
          PopoverHeading(group.title, note: group.note)

          ForEach(group.boards) { board in
            PopoverRow(
              board.name, detail: board.id == defaultId ? "\(board.typeLabel) · Default" : board.typeLabel,
              selected: board.id == current, highlighted: keyed == Self.row(board, in: group.title)
            ) {
              choose(board)
            } lead: {
              BrandMark.jira.image.resizable().renderingMode(.template).scaledToFit().frame(width: 14, height: 14)
                .foregroundStyle(Palette.blue)
            }
            .contextMenu {
              if board.id != defaultId {
                Button("Set as default", systemImage: "star") {
                  Task { await boards.makeDefault(board, app, changed: changed) }
                }
              }
            }
          }
        }

        PopoverSeparator()
        PopoverRow("Refresh boards") {
          Task { await boards.refresh(app, changed: changed) }
        } lead: {
          Image(systemName: "arrow.clockwise").font(.system(size: 13)).foregroundStyle(Palette.muted)
        }
      }
    }
    .disabled(boards.busy)
    .popoverKeys(rows.map(\.id), highlighted: $keyed) { id in
      if let board = rows.first(where: { $0.id == id })?.board { choose(board) }
    }
    .task { await boards.load(app) }
    .task(id: boards.searches ? boards.typed : "") { await boards.search(app) }
  }

  private var status: String? {
    if boards.list.value?.boards.isEmpty == true { return "Jira has no boards you can see. Check your Jira access." }
    if boards.searches, boards.found.value == nil { return boards.found.problem ?? "Searching Jira…" }
    if boards.list.value == nil { return boards.list.problem ?? "Reading boards…" }
    if boards.shown.isEmpty && opened.isEmpty { return "No board matches “\(boards.typed)”." }

    return nil
  }

  private func choose(_ board: JiraBoardSummary) {
    Task {
      if await boards.open(board, app) { pick(board.id) }
    }
  }
}
