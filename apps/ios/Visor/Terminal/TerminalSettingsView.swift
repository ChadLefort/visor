import SwiftUI

/// Settings › Terminal: the key bar's order. The first item sits at the left end as a circle, the
/// rest scroll, and the keyboard key always sits at the right end.
struct TerminalSettingsView: View {
  @AppStorage(TerminalSettings.keyBar) private var order = ""

  var body: some View {
    let items = KeyBarItem.arranged(order)

    List {
      Section {
        ForEach(items) { item in
          HStack(spacing: 12) {
            Text(item.title)
            Spacer()

            if item == items.first { Text("Left end").font(.footnote).foregroundStyle(Palette.dim) }
          }
        }
        .onMove { from, to in
          var moved = items

          moved.move(fromOffsets: from, toOffset: to)
          order = KeyBarItem.saved(moved)
        }
        .deleteDisabled(true)

        HStack(spacing: 12) {
          Text("Keyboard")
          Spacer()
          Text("Always right end").font(.footnote).foregroundStyle(Palette.dim)
        }
        .moveDisabled(true)
        .deleteDisabled(true)
      } header: {
        Text("Key bar")
      } footer: {
        Text(
          "Drag to sort. The first one sits at the left end as a circle. Panes shows only in a Rex tab with more than one pane."
        )
      }
      .listRowBackground(Palette.panel)

      Section {
        Button("Put the key bar back", role: .destructive) { order = "" }
      }
      .listRowBackground(Palette.panel)
    }
    .environment(\.editMode, .constant(.active))
    .listScreen()
    .navigationTitle("Terminal")
    .toolbarTitleDisplayMode(.large)
  }
}
