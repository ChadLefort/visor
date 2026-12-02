import SwiftUI
import VisorKit

struct DismissedNeedsView: View {
  @Environment(AppModel.self) private var app
  @State private var restored: Set<String> = []

  private var dismissed: [NeedDismissal] {
    (app.live.needs.dismissed ?? []).filter { !restored.contains($0.key) }
  }

  var body: some View {
    List {
      Section {
        ForEach(dismissed) { dismissal in
          DismissedNeedRow(dismissal: dismissal)
            .listRowBackground(Palette.panel)
            .swipeActions {
              Button("Restore", systemImage: "arrow.uturn.backward") { restore(dismissal) }.tint(Palette.blue)
            }
            .contextMenu {
              Button("Restore", systemImage: "arrow.uturn.backward") { restore(dismissal) }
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

  private func restore(_ dismissal: NeedDismissal) {
    restored.insert(dismissal.key)
    app.restoreNeed(dismissal.key)
  }
}

private struct DismissedNeedRow: View {
  let dismissal: NeedDismissal

  var body: some View {
    HStack(spacing: 12) {
      NeedIcon(kind: dismissal.need)

      VStack(alignment: .leading, spacing: 2) {
        Text("\(Text(dismissal.lead).fontWeight(.semibold)) \(dismissal.title)")
          .font(.body).foregroundStyle(Palette.text).lineLimit(2)
        Text([dismissal.reference, dismissal.status].compactMap { $0 }.joined(separator: " · "))
          .font(.footnote).foregroundStyle(Palette.dim).lineLimit(2)
      }
    }
    .accessibilityElement(children: .combine)
  }
}
