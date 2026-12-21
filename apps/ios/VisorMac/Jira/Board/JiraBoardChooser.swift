import SwiftUI
import VisorKit

struct JiraBoardChooser: View {
  @Environment(AppModel.self) private var app
  let current: Int?
  let saved: JiraBoards?
  let pick: (Int) -> Void
  let changed: () async -> Void
  @State private var list = Resource<JiraBoardList>()
  @State private var found = Resource<[JiraBoardSummary]>()
  @State private var query = ""
  @State private var busy = false
  @State private var failed: [String] = []
  @State private var keyed: String?

  private var typed: String { query.trimmingCharacters(in: .whitespaces) }
  private var searches: Bool { list.value?.complete == false && !typed.isEmpty }
  private var defaultId: Int? { saved?.defaultId }

  private var opened: [JiraBoardSummary] {
    let ids = Set(saved?.boards.compactMap(\.id) ?? [])

    return typed.isEmpty ? (list.value?.boards ?? []).filter { ids.contains($0.id) } : []
  }

  private var shown: [JiraBoardSummary] {
    ((searches ? found.value : list.value?.boards) ?? []).filter { $0.matches(typed) }
  }

  private var groups: [(title: String, note: String?, boards: [JiraBoardSummary])] {
    let saved = opened.isEmpty ? [] : [(title: "Saved", note: String?.none, boards: opened)]

    return saved + JiraBoardList.grouped(shown).map { ($0.name, $0.key, $0.boards) }
  }

  private var rows: [(id: String, board: JiraBoardSummary)] {
    groups.flatMap { group in group.boards.map { (Self.row($0, in: group.title), $0) } }
  }

  private static func row(_ board: JiraBoardSummary, in group: String) -> String { "\(group):\(board.id)" }

  var body: some View {
    VStack(spacing: 0) {
      PopoverSearchField(prompt: "Find a board", text: $query, width: PopoverWidth.rich)
        .onSubmit {
          if let first = groups.first?.boards.first { choose(first) }
        }

      PopoverPanel(width: PopoverWidth.rich) {
        if !failed.isEmpty {
          Label("Couldn't read \(failed.joined(separator: ", ")) again.", systemImage: "exclamationmark.triangle.fill")
            .font(.system(size: 13)).foregroundStyle(Palette.red).padding(Space.sm)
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
                Button("Set as default", systemImage: "star") { Task { await makeDefault(board) } }
              }
            }
          }
        }

        PopoverSeparator()
        PopoverRow("Refresh boards") {
          Task { await refresh() }
        } lead: {
          Image(systemName: "arrow.clockwise").font(.system(size: 13)).foregroundStyle(Palette.muted)
        }
      }
    }
    .disabled(busy)
    .popoverKeys(rows.map(\.id), highlighted: $keyed) { id in
      if let board = rows.first(where: { $0.id == id })?.board { choose(board) }
    }
    .task { await list.load(app.client) { _ in try await app.queries.fetch(JiraService.boardList) } }
    .task(id: searches ? typed : "") {
      guard searches else { return }

      await found.load(after: LinkSearch.pause, app.client) { _ in
        try await app.queries.fetch(JiraService.searchBoards(typed))
      }
    }
  }

  private var status: String? {
    if list.value?.boards.isEmpty == true { return "Jira has no boards you can see. Check your Jira access." }
    if searches, found.value == nil { return found.problem ?? "Searching Jira…" }
    if list.value == nil { return list.problem ?? "Reading boards…" }
    if shown.isEmpty && opened.isEmpty { return "No board matches “\(typed)”." }

    return nil
  }

  private func choose(_ board: JiraBoardSummary) {
    Task {
      busy = true

      defer { busy = false }

      let opened: Void? = await app.attempt("Couldn't open \(board.name)", JiraService.openBoard(board.id))

      if opened != nil { pick(board.id) }
    }
  }

  private func makeDefault(_ board: JiraBoardSummary) async {
    busy = true

    defer { busy = false }

    let made: Void? = await app.attempt("Couldn't make \(board.name) the default", JiraService.defaultBoard(board.id))

    if made != nil { await changed() }
  }

  private func refresh() async {
    busy = true

    defer { busy = false }

    guard let listed = await app.attempt("Couldn't refresh the boards", JiraService.refreshBoards) else { return }

    list.set(listed)
    failed = listed.failed ?? []
    await changed()
  }
}
