import SwiftUI
import VisorKit

struct WorkView: View {
  @Environment(AppModel.self) private var app
  @State private var filter = Filter.open
  @State private var query = ""
  @State private var chosen: Set<String> = []
  // swiftlint:disable:next unused_declaration - read only through its $ binding, which the analyzer misses
  @State private var picked: Set<String> = []
  @State private var assigned = Resource<[Dashboard.JiraState.Candidate]>()
  @State private var boards = Resource<JiraBoards>()
  @State private var moves = ProjectMoves()
  @State private var rows = RowMoves()
  @State private var editing: Project?
  private var folds = Folds()

  enum Filter: String, CaseIterable {
    case open = "Open"
    case needsYou = "Needs you"
    case working = "Working"
    case done = "Done"
  }

  var body: some View {
    let listed = app.dashboard.map(filtered)
    let board = listed?.board

    CardList {
      if let board {
        let places = RowPlaces(
          pinned: board.pinned.map(\.key),
          sections: ([board.unsorted] + board.projects.map(\.rows)).map { $0.map(\.key) },
          moves: rows, app: app)

        if !board.pinned.isEmpty || places.pinning {
          FoldingSection(
            title: "Pinned", symbol: "pin", key: Folds.pinned, items: board.pinned, pinning: places, folds: folds
          ) {
            row($0, places: places)
          }
        }

        if !board.unsorted.isEmpty {
          FoldingSection(
            title: "Unsorted", symbol: "tray", key: Self.unsortedKey, items: board.unsorted, folds: folds
          ) {
            row($0, places: places)
          }
        }

        ForEach(board.projects) { section in
          ProjectHeader(
            project: section.project, known: section.known, count: section.rows.count, groups: board.order,
            moves: moves, folds: folds, edit: { editing = section.project }
          )
          .cardHeader()

          if !folds.contains(section.project.path) && !section.rows.isEmpty {
            SwipeCard(color: section.project.rowBackground, inset: ConversationRow.inset) {
              ForEach(section.rows) { row($0, places: places) }
            }
          }
        }
      } else {
        ForEach(0..<2, id: \.self) { part in
          Text(part == 0 ? "Unsorted" : "Project").ghost(part * 3).font(.subheadline.weight(.semibold)).cardHeader()

          SwipeCard(inset: ConversationRow.inset) {
            ForEach(GhostSamples.tickets.indices.filter { $0 / 3 == part }, id: \.self) { index in
              label(GhostSamples.tickets[index]).ghostRow(index, label: "Loading work").cardRowSurface()
            }
          }
        }
      }

      if showsAssigned {
        AssignedTickets(
          candidates: app.dashboard?.jira?.candidates ?? [], assigned: assigned,
          empty: boards.value?.defaultBoard?.assignedEmpty)
      }

      if let board, !board.snoozed.isEmpty {
        FoldingSection(title: "Snoozed", symbol: "alarm", key: Folds.snoozed, items: board.snoozed, folds: folds) {
          row($0, trailing: $0.snoozed.map(ConversationRow.when), icon: "alarm")
        }
      }
    }
    .pageTitle("Work")
    .pinnedBar(.top) {
      VStack(spacing: 8) {
        Picker("Show", selection: $filter) {
          ForEach(Filter.allCases, id: \.self) { Text($0.rawValue).tag($0) }
        }
        .pickerStyle(.segmented)

        ConversationFilterChips(headings: listed?.menu ?? [], chosen: $chosen)
      }
    }
    .refreshable {
      async let assignedRead: Void = loadAssigned()

      await app.refresh()
      await assignedRead
    }
    .task(id: app.dashboard?.jira?.panel) { await loadAssigned() }
    .overlay {
      if board?.isEmpty == true, searching {
        ContentUnavailableView.search(text: query)
      } else if board?.isEmpty == true, !showsAssigned {
        ContentUnavailableView(
          "No work", systemImage: Place.work.symbol,
          description: Text("Tickets and chats in your projects show here."))
      }
    }
    .overlay {
      if let held = moves.held, let project = app.dashboard?.projects?.first(where: { $0.path == held.id }) {
        HeldHeaderPreview(held: held) {
          HStack(spacing: 8) {
            ProjectIcon(project: project)
            Text(project.name).font(.body.weight(.medium)).foregroundStyle(Palette.text)
          }
        }
      }
    }
    .sheet(item: $editing) { ProjectSheet(project: $0) }
    .onChange(of: app.dashboard?.projects) { moves.settle() }
    .onChange(of: app.dashboard.map(RowMoves.Ordering.init)) { rows.settle($1) }
    .conversationSelection(.work, shown: board.map(shown) ?? [], picked: $picked)
    .searchInBar("Search work", text: $query, enabled: app.selecting != .work)
    .toolbar {
      if app.selecting != .work, (listed?.menu ?? []).showsMenu(chosen: chosen) {
        ToolbarItem(placement: .topBarTrailing) {
          ConversationFilterMenu(label: "Filter work", headings: listed?.menu ?? [], chosen: $chosen)
        }
      }
    }
  }

  private static let unsortedKey = "unsorted"

  private var showsAssigned: Bool { filter == .open && !searching && app.dashboard?.jira?.panel == true }

  private var searching: Bool { !query.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty || !chosen.isEmpty }

  private var waiting: Set<String> { Set(app.live.needs.rows.compactMap(\.conversation)) }

  private func filtered(_ dashboard: Dashboard) -> (board: WorkBoard, menu: [ConversationFilters.Heading]) {
    let waiting = self.waiting
    let names = Dictionary((dashboard.projects ?? []).map { ($0.path, $0.name) }) { first, _ in first }
    let searched = { (item: Ticket) in matches(item, waiting) && item.matches(query) { names[$0] } }
    let options = ConversationFilters.work.options(
      board(dashboard) { _ in true }.items, chosen: chosen, projects: dashboard.projects ?? [])
    let shown = board(dashboard) { searched($0) && options.keeps($0, chosen: chosen, waiting: waiting) }

    return (shown, options.menu(board(dashboard, keeping: searched).items, chosen: chosen, waiting: waiting))
  }

  private func board(_ dashboard: Dashboard, keeping keep: (Ticket) -> Bool) -> WorkBoard {
    WorkBoard(
      rows.shown(dashboard), keeping: keep, order: moves.order(dashboard.projects ?? []),
      narrowed: filter != .open || searching)
  }

  private func shown(_ board: WorkBoard) -> [Ticket] {
    let pinned = folds.contains(Folds.pinned) ? [] : board.pinned
    let unsorted = folds.contains(Self.unsortedKey) ? [] : board.unsorted

    let projects = board.projects.filter { !folds.contains($0.project.path) }.flatMap(\.rows)
    let snoozed = folds.contains(Folds.snoozed) ? [] : board.snoozed

    return pinned + unsorted + projects + snoozed
  }

  private func loadAssigned() async {
    guard app.dashboard?.jira?.panel == true else { return }

    async let board: Void = boards.load(app.client) { try await $0.jiraBoards() }

    await assigned.load(app.client) { try await $0.assignedJira() }
    await board
  }

  private func row(
    _ item: Ticket, places: RowPlaces? = nil, trailing: String? = nil, icon: String? = nil
  )
    -> some View
  {
    ConversationCardRow(item: item, list: .work, picked: $picked, places: places) {
      label(item, trailing: trailing, icon: icon)
    }
  }

  private func label(_ item: Ticket, trailing: String? = nil, icon: String? = nil) -> some View {
    VStack(alignment: .leading, spacing: 3) {
      ConversationRow(item: item, trailing: trailing, icon: icon)

      if !item.isChat {
        Text(item.statusLine).font(.caption).foregroundStyle(Palette.dim).padding(.leading, 30)
      }
    }
  }

  private func matches(_ item: Ticket, _ waiting: Set<String>) -> Bool {
    switch filter {
    case .open: item.status != .completed
    case .needsYou: waiting.contains(item.key)
    case .working: item.status == .running
    case .done: item.status == .completed
    }
  }
}
