import SwiftUI
import VisorKit

struct WorkView: View {
  @Environment(AppModel.self) private var app
  @ShownDashboard private var dashboard
  @Environment(\.windowVisibility) private var window
  @State private var query = ""
  @State private var chosen: Set<String> = []
  @State private var showAll = false
  // swiftlint:disable:next unused_declaration - read only through its $ binding, which the analyzer misses
  @State private var picked: Set<String> = []
  @State private var moves = ProjectMoves()
  @State private var rows = RowMoves()
  @State private var editing: Project?
  private var folds = Folds()
  @State private var jira = JiraBoardModel()

  var body: some View {
    let listed = dashboard.map {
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
    let candidates = showsAssigned ? dashboard?.jira?.candidates ?? [] : []

    ConversationListPage(
      list: .work, shown: listed?.shown(folds, showAll: showAll) ?? [], picked: $picked, places: places,
      opens: Dictionary(
        candidates.map { candidate in
          (AssignedTickets.tag(candidate), { app.path.append(.jiraIssue(candidate.key)) })
        }
      ) { first, _ in first }
    ) {
      if let board, let places {
        if board.needs.isEmpty, !app.live.needsLoaded, app.live.needsProblem == nil {
          GhostGroups(
            label: "Loading what needs you",
            groups: [
              GhostGroup(
                title: "Needs you", symbol: Place.needs.symbol, items: Array(GhostSamples.tickets.prefix(2)))
            ])
        }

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
        WorkGroupsGhost()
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
      async let assignedRead: Void = refreshAssigned()

      await app.refresh()
      await assignedRead
    }
    .task(id: dashboard?.jira?.panel) { await watchAssigned() }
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
      if let held = moves.held, let project = dashboard?.projects?.first(where: { $0.path == held.id }) {
        HeldHeaderPreview(held: held) {
          HStack(spacing: Space.xs) {
            ProjectIcon(project: project)
            Text(project.name).font(.system(size: 13, weight: .medium)).foregroundStyle(Palette.text)
          }
        }
      }
    }
    .onChange(of: dashboard?.projects) { moves.settle() }
    .onChange(of: dashboard.map(RowMoves.Ordering.init)) { rows.settle($1) }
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

  private var showsAssigned: Bool { !searching && dashboard?.jira?.panel == true }

  private var searching: Bool { WorkListing.searching(query: query, chosen: chosen) }

  private var assigned: Cached<[Dashboard.JiraState.Candidate]> { app.queries[JiraService.assigned] }

  private func refreshAssigned() async {
    guard dashboard?.jira?.panel == true else { return }

    await assigned.refresh()
  }

  private func watchAssigned() async {
    guard dashboard?.jira?.panel == true else { return }

    async let shape: Void = app.queries[SettingsService.snapshot].watch()

    await assigned.watch(seen: window.seen)
    await shape
  }

  private func row(_ item: Ticket, status: String? = nil, icon: String? = nil) -> some View {
    ConversationCardRow(item: item) {
      ConversationRowLabel(item: item, status: status, icon: icon)
    }
  }
}

struct WorkGhost: View {
  var body: some View { ConversationListGhost { WorkGroupsGhost() } }
}

private struct WorkGroupsGhost: View {
  @Environment(AppModel.self) private var app
  private var folds = Folds()

  var body: some View { GhostGroups(label: "Loading work", groups: groups) }

  private var groups: [GhostGroup] {
    guard let dashboard = app.dashboard else {
      return ["Unsorted", "Project"].enumerated().map { part, title in
        GhostGroup(title: title, symbol: "tray", items: Array(GhostSamples.tickets.dropFirst(part * 3).prefix(3)))
      }
    }

    let board = WorkListing(
      dashboard, query: "", chosen: [], waiting: app.live.needs.rows.compactMap(\.conversation),
      order: (dashboard.projects ?? []).map(\.path)
    ).board
    let known = [
      GhostGroup(needs: board.needs, folds: folds),
      GhostGroup(title: "Pinned", symbol: "pin", items: board.pinned, open: !folds.contains(Folds.pinned)),
      GhostGroup(
        title: "Unsorted", symbol: "tray", items: board.unsorted, open: !folds.contains(WorkListing.unsortedKey)),
    ].filter { !$0.items.isEmpty }
    let projects = board.projects.map { section in
      GhostGroup(
        title: section.project.name, symbol: "folder", items: section.rows,
        open: !folds.contains(section.project.path), wash: section.project.wash(0.12))
    }

    return known + projects + assigned(dashboard)
  }

  private func assigned(_ dashboard: Dashboard) -> [GhostGroup] {
    guard dashboard.jira?.panel == true else { return [] }

    let tickets = GhostSamples.tickets.prefix(dashboard.jira?.candidates?.count ?? 0)

    return [
      GhostGroup(
        title: "Assigned", symbol: "ticket", items: Array(tickets), open: !folds.contains(AssignedTickets.key))
    ]
  }
}
