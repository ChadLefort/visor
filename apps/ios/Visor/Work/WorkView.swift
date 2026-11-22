import SwiftUI
import VisorKit

/// The work board, as the web's: tickets by the stage they're in, what needs the owner first in each,
/// with a filter for what's working, waiting or done.
struct WorkView: View {
  @Environment(AppModel.self) private var app
  @State private var filter = Filter.open

  enum Filter: String, CaseIterable {
    case open = "Open"
    case needsYou = "Needs you"
    case working = "Working"
    case done = "Done"
  }

  var body: some View {
    let waiting = Set(app.needRows.compactMap(\.conversation))
    let tickets = (app.dashboard?.tickets ?? []).filter { !$0.isArchived && matches($0, waiting) }
    let stages = Dictionary(grouping: tickets, by: \.stageName)
    let order = stageOrder(tickets)

    List {
      Section {
        Picker("Show", selection: $filter) {
          ForEach(Filter.allCases, id: \.self) { Text($0.rawValue).tag($0) }
        }
        .pickerStyle(.segmented)
      }
      .listRowBackground(Color.clear)
      .listRowInsets(EdgeInsets(top: 0, leading: 16, bottom: 0, trailing: 16))

      if app.dashboard == nil {
        ForEach(0..<2, id: \.self) { stage in
          Section {
            ForEach(GhostSamples.tickets.indices.filter { $0 / 3 == stage }, id: \.self) { index in
              row(GhostSamples.tickets[index]).ghostRow(index, label: "Loading the board")
            }
          } header: {
            Text(stage == 0 ? "Building" : "Review").ghost(stage * 3)
          }
          .listRowBackground(Palette.panel)
        }
      }

      ForEach(order, id: \.self) { stage in
        Section {
          ForEach((stages[stage] ?? []).sorted { Self.first($0, $1, waiting) }) { ticket in
            NavigationLink(value: Route.conversation(ticket.key)) {
              row(ticket)
            }
            .conversationMenu(ticket)
          }
        } header: {
          HStack {
            Text(stage)
            Text("\((stages[stage] ?? []).count)").font(.caption.monospacedDigit()).foregroundStyle(Palette.dim)
          }
        }
        .listRowBackground(Palette.panel)
      }
    }
    .navigationLinkIndicatorVisibility(.hidden)
    .listScreen()
    .navigationTitle("Work")
    .toolbarTitleDisplayMode(.large)
    .paletteButton()
    .refreshable { await app.refresh() }
    .overlay {
      if tickets.isEmpty, app.dashboard != nil {
        ContentUnavailableView(
          "No tickets", systemImage: "square.grid.2x2", description: Text("Tickets Visor works on show here by stage."))
      }
    }
  }

  private func row(_ ticket: Ticket) -> some View {
    VStack(alignment: .leading, spacing: 3) {
      ConversationRow(item: ticket)
      Text(ticket.statusLine).font(.caption).foregroundStyle(Palette.dim).padding(.leading, 30)
    }
  }

  // What needs the owner is what Needs you lists.
  private func matches(_ ticket: Ticket, _ waiting: Set<String>) -> Bool {
    switch filter {
    case .open: ticket.status != .completed
    case .needsYou: waiting.contains(ticket.key)
    case .working: ticket.status == .running
    case .done: ticket.status == .completed
    }
  }

  // Stages in the order the tickets' own workflows list them, so the board reads left to right.
  private func stageOrder(_ tickets: [Ticket]) -> [String] {
    var seen: [String] = []

    for ticket in tickets.sorted(by: { ($0.stageIndex ?? 0) < ($1.stageIndex ?? 0) })
    where !seen.contains(ticket.stageName) {
      seen.append(ticket.stageName)
    }

    return seen
  }

  // What needs the owner first, then what's working, then the most recent.
  private static func first(_ a: Ticket, _ b: Ticket, _ waiting: Set<String>) -> Bool {
    let rank = { (ticket: Ticket) -> Int in
      if waiting.contains(ticket.key) { return 0 }

      return ticket.status == .running ? 1 : 2
    }

    return rank(a) == rank(b) ? a.updated > b.updated : rank(a) < rank(b)
  }
}
