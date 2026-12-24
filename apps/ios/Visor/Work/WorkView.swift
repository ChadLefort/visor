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

    ListPage {
      if let board {
        let places = RowPlaces(
          pinned: board.pinned.map(\.key),
          sections: ([board.unsorted] + board.projects.map(\.rows)).map { $0.map(\.key) },
          moves: rows, app: app)

        NeedsYouSection(items: board.needs, showAll: $showAll, folds: folds) { row($0) }

        if !board.pinned.isEmpty || places.pinning {
          FoldingSection(
            title: "Pinned", symbol: "pin", key: Folds.pinned, items: board.pinned, pinning: places, folds: folds
          ) {
            row($0, places: places)
          }
        }

        if !board.unsorted.isEmpty {
          FoldingSection(
            title: "Unsorted", symbol: "tray", key: WorkListing.unsortedKey, items: board.unsorted, folds: folds
          ) {
            row($0, places: places)
          }
        }

        ForEach(board.projects) { section in
          ProjectHeader(
            project: section.project, known: section.known, count: section.rows.count, groups: board.order,
            moves: moves, folds: folds, edit: { editing = section.project }
          )
          .listHeader()

          if !folds.contains(section.project.path) && !section.rows.isEmpty {
            RowGroup(color: section.project.rowBackground, inset: ConversationRow.inset) {
              ForEach(section.rows) { row($0, places: places) }
            }
          }
        }
      } else {
        ForEach(0..<2, id: \.self) { part in
          Text(part == 0 ? "Unsorted" : "Project").ghost(part * 3).font(.subheadline.weight(.semibold)).listHeader()

          RowGroup(inset: ConversationRow.inset) {
            ForEach(GhostSamples.tickets.indices.filter { $0 / 3 == part }, id: \.self) { index in
              label(GhostSamples.tickets[index]).ghostRow(index, label: "Loading work").listRowSurface()
            }
          }
        }
      }

      if showsAssigned {
        AssignedTickets(
          candidates: app.dashboard?.jira?.candidates ?? [], assigned: assigned,
          empty: jira.boards(app.queries)?.defaultBoard?.assignedEmpty, folds: folds)
      }

      if let board, !board.snoozed.isEmpty {
        FoldingSection(title: "Snoozed", symbol: "alarm", key: Folds.snoozed, items: board.snoozed, folds: folds) {
          row($0, trailing: $0.snoozed.map(ConversationRow.when), icon: "alarm")
        }
      }
    }
    .pageTitle("Work")
    .ringRefreshable {
      async let assignedRead: Void = refreshAssigned()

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
    .conversationSelection(.work, shown: listed?.shown(folds, showAll: showAll) ?? [], picked: $picked)
    .conversationSearch("Search work", text: $query, enabled: app.selecting != .work)
    .toolbar {
      if app.selecting != .work, (listed?.menu ?? []).showsMenu(chosen: chosen) {
        ToolbarItem(placement: .barTrailing) {
          ConversationFilterMenu(label: "Filter work", headings: listed?.menu ?? [], chosen: $chosen)
        }
      }
    }
  }

  private var showsAssigned: Bool { !searching && app.dashboard?.jira?.panel == true }

  private var searching: Bool { WorkListing.searching(query: query, chosen: chosen) }

  private var assigned: Cached<[Dashboard.JiraState.Candidate]> { app.queries[JiraService.assigned] }

  private func refreshAssigned() async {
    guard app.dashboard?.jira?.panel == true else { return }

    await assigned.refresh()
  }

  private func watchAssigned() async {
    guard app.dashboard?.jira?.panel == true else { return }

    async let shape: Void = app.queries[SettingsService.snapshot].watch()

    await assigned.watch()
    await shape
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
    ConversationRowLabel(item: item, trailing: trailing, icon: icon, status: item.isChat ? nil : item.statusLine)
  }
}
