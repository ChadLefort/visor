import SwiftUI
import VisorKit

struct WorkView: View {
  @Environment(AppModel.self) private var app
  @State private var query = ""
  @State private var chosen: Set<String> = []
  @State private var showAll = false
  // swiftlint:disable:next unused_declaration - read only through its $ binding, which the analyzer misses
  @State private var picked: Set<String> = []
  @State private var moves = ProjectMoves()
  @State private var rows = RowMoves()
  @State private var editing: Project?
  private var folds = Folds()
  private let jira = JiraBoardModel()

  var body: some View {
    let listed = app.dashboard.map {
      WorkListing(
        rows.shown($0), query: query, chosen: chosen, waiting: app.live.needs.rows.compactMap(\.conversation),
        order: moves.order($0.projects ?? []))
    }
    let board = listed?.board
    let places = board.map { board in
      RowPlaces(
        pinned: board.pinned.map(\.key),
        sections: ([board.unsorted] + board.projects.map(\.rows)).map { $0.map(\.key) },
        moves: rows, app: app)
    }
    let candidates = showsAssigned ? app.dashboard?.jira?.candidates ?? [] : []

    ConversationListPage(
      list: .work, shown: listed?.shown(folds, showAll: showAll) ?? [], picked: $picked, places: places,
      opens: Dictionary(
        candidates.map { candidate in
          (AssignedTickets.tag(candidate), { app.path.append(.jiraIssue(candidate.key)) })
        }
      ) { first, _ in first }
    ) {
      if let board, let places {
        if board.needs.isEmpty, !app.live.needsLoaded, app.live.needsProblem == nil { NeedsGhost() }

        NeedsYouSection(items: board.needs, showAll: $showAll, folds: folds) { item in
          ConversationCardRow(item: item) { NeedsYouRowLabel(item: item) }
        }

        if !board.pinned.isEmpty {
          FoldingSection(
            title: "Pinned", symbol: "pin", key: Folds.pinned, items: board.pinned, places: places,
            takes: places.pin, folds: folds
          ) {
            row($0)
          }
        }

        if !board.unsorted.isEmpty {
          FoldingSection(
            title: "Unsorted", symbol: "tray", key: WorkListing.unsortedKey, items: board.unsorted, places: places,
            folds: folds
          ) {
            row($0)
          }
        }

        ForEach(board.projects) { section in
          ProjectHeader(
            project: section.project, known: section.known, count: section.rows.count, groups: board.order,
            moves: moves, folds: folds, edit: { editing = section.project }
          )
          .anchoredPopover(isPresented: $editing.presents(section.project), arrowEdge: .bottom) {
            ProjectSheet(project: section.project)
          }
          .cardHeader(
            open: !folds.contains(section.project.path) && !section.rows.isEmpty,
            wash: section.project.wash(0.12))

          if !folds.contains(section.project.path) {
            CardRows(items: section.rows, places: places) { row($0) }
          }
        }
      } else {
        WorkGhosts()
      }
    } aside: {
      if showsAssigned {
        AssignedTickets(
          candidates: candidates, assigned: assigned, empty: jira.boards(app.queries)?.defaultBoard?.assignedEmpty,
          folds: folds)
      }

      if let board, !board.snoozed.isEmpty {
        FoldingSection(
          title: "Snoozed", symbol: "alarm", key: Folds.snoozed, items: board.snoozed, folds: folds
        ) {
          row($0, status: $0.snoozed.map(ConversationRowLabel.snoozed), icon: "alarm")
        }
      }
    }
    .pageTitle("Work", subtitle: listed.map { Self.subtitle($0.board) })
    .ringRefreshable {
      async let assignedRead: Void = assigned.refresh()

      await app.refresh()
      await assignedRead
    }
    .task(id: app.dashboard?.jira?.panel) { await watchAssigned() }
    .overlay {
      if board?.isEmpty == true, searching {
        ContentUnavailableView.search(text: query)
      } else if board?.isEmpty == true, !showsAssigned {
        MascotEmptyState(
          title: "No work yet", message: "Tickets and chats in your projects show here.",
          primary: .init(label: "New chat", symbol: "square.and.pencil") { app.compose = NewChatRequest() })
      }
    }
    .overlay {
      if let held = moves.held, let project = app.dashboard?.projects?.first(where: { $0.path == held.id }) {
        HeldHeaderPreview(held: held) {
          HStack(spacing: Space.xs) {
            ProjectIcon(project: project)
            Text(project.name).font(.system(size: 13, weight: .medium)).foregroundStyle(Palette.text)
          }
        }
      }
    }
    .onChange(of: app.dashboard?.projects) { moves.settle() }
    #if DEBUG
      // oxlint-disable-next-line visor/comments -- -VisorShow is passed by the screenshot capture script; resizing closes popovers
      // For screenshots: `-VisorShow edit-project` opens the first project's editor once the capture has sized the
      // window, since resizing it closes a popover.
      .task(id: board?.projects.first?.project) {
        guard DemoMode.panel == "edit-project", let project = board?.projects.first?.project else { return }

        try? await Task.sleep(for: .seconds(4))

        if !Task.isCancelled { editing = project }
      }
    #endif
    .onChange(of: app.dashboard.map(RowMoves.Ordering.init)) { rows.settle($1) }
    .pageTools {
      // oxlint-disable-next-line visor/comments -- macOS popover placement near the window edge
      // The filter before the search field, so its popover opens inside the window rather than past its edge.
      if (listed?.menu ?? []).showsMenu(chosen: chosen) {
        PageTool {
          ConversationFilterMenu(label: "Filter work", headings: listed?.menu ?? [], chosen: $chosen)
            .buttonStyle(ToolbarButtonStyle(iconOnly: true))
        }
      }

      PageTool { DeskSearchField(prompt: "Search work", text: $query) }
    }
  }

  private static func subtitle(_ board: WorkBoard) -> String {
    let open = board.items.count - board.snoozed.count

    return board.needs.isEmpty ? "\(open) open" : "\(open) open, \(board.needs.count) need you"
  }

  private var showsAssigned: Bool { !searching && app.dashboard?.jira?.panel == true }

  private var searching: Bool { WorkListing.searching(query: query, chosen: chosen) }

  private var assigned: Cached<[Dashboard.JiraState.Candidate]> { app.queries[JiraService.assigned] }

  private func watchAssigned() async {
    guard app.dashboard?.jira?.panel == true else { return }

    async let shape: Void = app.queries[SettingsService.snapshot].watch()

    await assigned.watch()
    await shape
  }

  private func row(_ item: Ticket, status: String? = nil, icon: String? = nil) -> some View {
    ConversationCardRow(item: item) {
      ConversationRowLabel(item: item, status: status, icon: icon)
    }
  }
}

private struct NeedsGhost: View {
  var body: some View {
    Text("Needs you").font(.system(size: 15, weight: .semibold)).ghost()
      .frame(maxWidth: .infinity, alignment: .leading)
      .cardHeader(open: true)

    ForEach(0..<2, id: \.self) { index in
      ConversationRowLabel(item: GhostSamples.tickets[index + 1])
        .ghostRow(index + 1, label: "Loading what needs you")
        .frame(minHeight: ConversationRowLabel.height)
        .selectionDisabled()
        .cardRow(last: index == 1)
    }
  }
}

private struct WorkGhosts: View {
  var body: some View {
    ForEach(0..<2, id: \.self) { part in
      let indices = GhostSamples.tickets.indices.filter { $0 / 3 == part }

      Text(part == 0 ? "Unsorted" : "Project").font(.system(size: 15, weight: .semibold)).ghost(part * 3)
        .frame(maxWidth: .infinity, alignment: .leading)
        .cardHeader(open: true)

      ForEach(indices, id: \.self) { index in
        ConversationRowLabel(item: GhostSamples.tickets[index])
          .ghostRow(index, label: "Loading work")
          .frame(minHeight: ConversationRowLabel.height)
          .selectionDisabled()
          .cardRow(last: index == indices.last)
      }
    }
  }
}
