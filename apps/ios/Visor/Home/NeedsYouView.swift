import SwiftUI
import VisorKit

struct NeedsYouView: View {
  @Environment(AppModel.self) private var app

  var body: some View {
    List {
      if !app.live.needsLoaded, app.live.needsProblem == nil {
        Section {
          ForEach(Array(GhostSamples.needs.enumerated()), id: \.offset) { index, row in
            NeedRowView(row: row)
              .ghostRow(index, label: "Loading what needs you")
              .listRowInsets(EdgeInsets())
              .listRowBackground(Palette.panel)
          }
        } header: {
          Text("Waiting on approval").ghost()
        }
      }

      section("Waiting on approval", [.approval])
      section("Blocked", [.blocked])
      section("Questions", [.question])
      section("Coming up", [.event, .todo])
      section("Everything else", [.review, .completed, .other])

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
    .listScreen()
    .pageTitle("Needs you")
    .toolbar {
      if !(app.live.needs.dismissed ?? []).isEmpty {
        ToolbarItem(placement: .topBarTrailing) {
          NavigationLink {
            DismissedNeedsView()
          } label: {
            Label("Dismissed", systemImage: "eye.slash")
          }
        }
      }
    }
    .refreshable { await app.refresh() }
    .overlay {
      if let problem = app.live.needsProblem {
        ContentUnavailableView(
          "Can't read what needs you", systemImage: "exclamationmark.triangle", description: Text(problem))
      } else if app.live.needsLoaded && app.live.needs.rows.isEmpty && !app.live.needs.loading {
        ContentUnavailableView(
          "Nothing needs you", systemImage: "checkmark.circle",
          description: Text("Approvals, blockers and questions land here."))
      }
    }
  }

  @ViewBuilder
  private func section(_ title: String, _ kinds: [NeedKind]) -> some View {
    let rows = app.live.needs.rows.filter { kinds.contains($0.need) }

    if !rows.isEmpty {
      Section(title) {
        ForEach(rows) { row in
          NeedRowView(row: row)
            .listRowInsets(EdgeInsets())
            .listRowBackground(Palette.panel)
            .swipeActions {
              ForEach(
                row.actions.filter { $0.id == NeedRow.Action.snooze || $0.id == NeedRow.Action.dismiss }, id: \.id
              ) { action in
                Button(action.label) { app.act(action, on: row) }.tint(
                  action.id == NeedRow.Action.dismiss ? Palette.blue : Palette.active)
              }
            }
        }
      }
    }
  }
}
