import SwiftUI
import VisorKit

struct DismissedNeedsView: View {
  @Environment(AppModel.self) private var app
  private var dismissed: [NeedDismissal] { app.live.needs.dismissed ?? [] }

  var body: some View {
    List {
      Section {
        ForEach(dismissed) { dismissal in
          DismissedNeedRow(dismissal: dismissal)
            .iconSwipeActions(edge: .leading) {
              Button("Restore", systemImage: "arrow.uturn.backward") { app.restoreNeed(dismissal.key) }.swipe(.undo)
            }
            .swipeRowBackground(row: dismissal.id, of: dismissed.map(\.id))
            .contextMenu {
              Button("Restore", systemImage: "arrow.uturn.backward") { app.restoreNeed(dismissal.key) }
            }
        }
      } footer: {
        if !dismissed.isEmpty { Text("Restore one to show it in Needs you again.") }
      }
    }
    .listScreen()
    .pageTitle("Dismissed")
    .overlay {
      if dismissed.isEmpty {
        ContentUnavailableView(
          "Nothing dismissed", systemImage: "eye.slash", description: Text("Rows you dismiss from Needs you land here.")
        )
      }
    }
  }
}

private struct DismissedNeedRow: View {
  let dismissal: NeedDismissal

  var body: some View {
    HStack(spacing: 12) {
      NeedIcon(dismissal: dismissal)

      VStack(alignment: .leading, spacing: 2) {
        Text("\(Text(dismissal.lead).fontWeight(.semibold)) \(dismissal.title)")
          .font(.body).foregroundStyle(Palette.text).lineLimit(2)
        Text([dismissal.reference, dismissal.shownStatus()].compactMap { $0 }.joined(separator: " · "))
          .font(.footnote).foregroundStyle(Palette.dim).lineLimit(2)
      }
    }
    .accessibilityElement(children: .combine)
  }
}
