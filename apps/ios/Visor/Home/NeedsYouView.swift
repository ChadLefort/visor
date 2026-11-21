import SwiftUI
import VisorKit

/// Everything that needs the owner, grouped the way the mock groups it, in the server's order.
struct NeedsYouView: View {
  @Environment(AppModel.self) private var app

  var body: some View {
    List {
      section("Waiting on approval", ["approval"])
      section("Blocked", ["blocked"])
      section("Questions", ["question"])
      section("Coming up", ["event", "todo"])
      section("Everything else", ["review", "other"])

      if let running = app.dashboard?.running, !running.isEmpty {
        Section("Running") {
          ForEach(running) { item in
            NavigationLink(value: Route.conversation(item.key)) { ConversationRow(item: item) }
              .listRowBackground(Palette.panel)
              .conversationMenu(item)
          }
        }
      }
    }
    .navigationLinkIndicatorVisibility(.hidden)
    .scrollContentBackground(.hidden)
    .background(Palette.bg)
    .navigationTitle("Needs you")
    .paletteButton()
    .toolbarTitleDisplayMode(.large)
    .refreshable { app.refreshNeeds(after: .zero) }
    .overlay {
      if app.needRows.isEmpty && !app.needs.loading {
        ContentUnavailableView(
          "Nothing needs you", systemImage: "checkmark.circle",
          description: Text("Approvals, blockers and questions land here."))
      }
    }
  }

  @ViewBuilder
  private func section(_ title: String, _ kinds: [String]) -> some View {
    let rows = app.needRows.filter { kinds.contains($0.kind) }

    if !rows.isEmpty {
      Section(title) {
        ForEach(rows) { row in
          NeedRowView(row: row)
            .listRowInsets(EdgeInsets())
            .listRowBackground(Palette.panel)
            .swipeActions {
              ForEach(row.actions.filter { $0.id == "snooze" || $0.id == "dismiss" }, id: \.id) { action in
                Button(action.label) { app.act(action, on: row) }.tint(
                  action.id == "dismiss" ? Palette.blue : Palette.active)
              }
            }
        }
      }
    }
  }
}

/// Snooze and archive, from a conversation row's swipe or its menu.
struct ConversationSwipes: View {
  @Environment(AppModel.self) private var app
  let item: Ticket

  var body: some View {
    Button("Archive", systemImage: "archivebox") { app.archive(item.key) }
      .tint(Palette.blue)

    Menu {
      Button("In an hour") { app.snooze(item.key, until: .now.addingTimeInterval(3600)) }
      Button("This evening") { app.snooze(item.key, until: Self.today(at: 18)) }
      Button("Tomorrow morning") { app.snooze(item.key, until: Self.today(at: 9).addingTimeInterval(86_400)) }
      Button("Next week") { app.snooze(item.key, until: Self.today(at: 9).addingTimeInterval(7 * 86_400)) }
    } label: {
      Label("Snooze", systemImage: "alarm")
    }
    .tint(Palette.active)
  }

  static func today(at hour: Int) -> Date {
    let date = Calendar.current.date(bySettingHour: hour, minute: 0, second: 0, of: .now) ?? .now

    return date > .now ? date : date.addingTimeInterval(86_400)
  }
}
