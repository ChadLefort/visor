import SwiftUI
import VisorKit

struct WorkView: View {
  @Environment(AppModel.self) private var app
  @State private var filter = Filter.open
  // swiftlint:disable:next unused_declaration - read only through its $ binding, which the analyzer misses
  @State private var picked: Set<String> = []
  @State private var swiped: String?

  enum Filter: String, CaseIterable {
    case open = "Open"
    case needsYou = "Needs you"
    case working = "Working"
    case done = "Done"
  }

  var body: some View {
    let waiting = Set(app.live.needs.rows.compactMap(\.conversation))
    let tickets = (app.dashboard?.tickets ?? []).filter { !$0.isArchived && matches($0, waiting) }
    let stages = Dictionary(grouping: tickets, by: \.stageName)
    let order = stageOrder(tickets)

    List(selection: $picked) {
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
        let tickets = (stages[stage] ?? []).sorted { Self.first($0, $1, waiting) }

        Section {
          ForEach(tickets) { ticket in
            NavigationLink(value: Route.conversation(ticket.key)) {
              row(ticket)
            }
            .conversationMenu(ticket, swipes: .work)
            .swipeRowBackground(row: ticket.id, of: tickets.map(\.id), swiped: $swiped)
          }
        } header: {
          HStack {
            Text(stage)
            Text("\((stages[stage] ?? []).count)").font(.caption.monospacedDigit()).foregroundStyle(Palette.dim)
          }
        }
      }
    }
    .navigationLinkIndicatorVisibility(.hidden)
    .listScreen()
    .pageTitle("Work")
    .pinnedBar(.top) {
      Picker("Show", selection: $filter) {
        ForEach(Filter.allCases, id: \.self) { Text($0.rawValue).tag($0) }
      }
      .pickerStyle(.segmented)
    }
    .refreshable { await app.refresh() }
    .overlay {
      if tickets.isEmpty, app.dashboard != nil {
        ContentUnavailableView(
          "No tickets", systemImage: "square.grid.2x2", description: Text("Tickets Visor works on show here by stage."))
      }
    }
    .conversationSelection(.work, shown: tickets, picked: $picked)
  }

  private func row(_ ticket: Ticket) -> some View {
    VStack(alignment: .leading, spacing: 3) {
      ConversationRow(item: ticket)
      Text(ticket.statusLine).font(.caption).foregroundStyle(Palette.dim).padding(.leading, 30)
    }
  }

  private func matches(_ ticket: Ticket, _ waiting: Set<String>) -> Bool {
    switch filter {
    case .open: ticket.status != .completed
    case .needsYou: waiting.contains(ticket.key)
    case .working: ticket.status == .running
    case .done: ticket.status == .completed
    }
  }

  private func stageOrder(_ tickets: [Ticket]) -> [String] {
    var seen: [String] = []

    for ticket in tickets.sorted(by: { ($0.stageIndex ?? 0) < ($1.stageIndex ?? 0) })
    where !seen.contains(ticket.stageName) {
      seen.append(ticket.stageName)
    }

    return seen
  }

  private static func first(_ a: Ticket, _ b: Ticket, _ waiting: Set<String>) -> Bool {
    let rank = { (ticket: Ticket) -> Int in
      if waiting.contains(ticket.key) { return 0 }

      return ticket.status == .running ? 1 : 2
    }

    return rank(a) == rank(b) ? a.updated > b.updated : rank(a) < rank(b)
  }
}
