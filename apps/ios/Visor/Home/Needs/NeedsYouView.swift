import SwiftUI
import VisorKit

struct NeedsYouView: View {
  @Environment(AppModel.self) private var app

  var body: some View {
    CardList {
      if !app.live.needsLoaded, app.live.needsProblem == nil {
        CountHeading(title: "Waiting on approval", count: GhostSamples.needs.count, counting: "needs").ghost()
          .cardHeader()

        SwipeCard {
          ForEach(Array(GhostSamples.needs.enumerated()), id: \.offset) { index, row in
            NeedRowView(row: row).ghostRow(index, label: "Loading what needs you")
          }
        }
      }

      ForEach(NeedGroups.all, id: \.title) { group in section(group.title, group.kinds) }

      if let running = app.dashboard?.running, !running.isEmpty {
        CountHeading(title: "Running", count: running.count, counting: running.count == 1 ? "chat" : "chats")
          .cardHeader()

        SwipeCard(inset: ConversationRow.inset) {
          ForEach(running) { item in
            NavigationLink(value: Route.conversation(item.key)) { ConversationRow(item: item) }
              .buttonStyle(CardRowStyle())
              .conversationMenu(item)
          }
        }
      }
    }
    .pageTitle("Needs you")
    .toolbar {
      if !(app.live.needs.dismissed ?? []).isEmpty {
        ToolbarItem(placement: .barTrailing) {
          NavigationLink {
            DismissedNeedsView().ignoresOtherPanesKeyboard()
          } label: {
            Label("Dismissed", systemImage: "eye.slash")
          }
        }
      }
    }
    .ringRefreshable { await app.refresh() }
    .overlay {
      if let problem = app.live.needsProblem {
        ContentUnavailableView(
          "Can't read what needs you", systemImage: "exclamationmark.triangle", description: Text(problem))
      } else if app.live.needsLoaded && app.live.needs.rows.isEmpty && !app.live.needs.loading
        && (app.dashboard?.running ?? []).isEmpty
      {
        MascotEmptyState(title: "Nothing needs you", message: "Approvals, blockers and questions land here.")
      }
    }
  }

  @ViewBuilder
  private func section(_ title: String, _ kinds: [NeedKind]) -> some View {
    let rows = app.live.needs.rows.filter { kinds.contains($0.need) }

    if !rows.isEmpty {
      CountHeading(title: title, count: rows.count, counting: rows.count == 1 ? "need" : "needs").cardHeader()

      SwipeCard {
        ForEach(rows) { row in
          NeedRowView(row: row)
            .iconSwipeActions(edge: .leading) {
              swipe(row, NeedRow.Action.snooze, symbol: "alarm", kind: .snooze)
            }
            .iconSwipeActions(edge: .trailing) {
              swipe(row, NeedRow.Action.dismiss, symbol: "eye.slash", kind: .archive)
            }
        }
      }
    }
  }

  @ViewBuilder
  private func swipe(_ row: NeedRow, _ id: String, symbol: String, kind: SwipeKind) -> some View {
    if let action = row.actions.first(where: { $0.id == id }) {
      Button(action.label, systemImage: symbol) { app.act(action, on: row) }.swipe(kind)
    }
  }
}
