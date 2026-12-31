import SwiftUI
import VisorKit

struct NewPaneToolbarButton: View {
  @Environment(PaneStore.self) private var store
  @Environment(Keyboard.self) private var keyboard

  var body: some View {
    Menu {
      menuItems
    } label: {
      Label("New pane", systemImage: "plus")
    } primaryAction: {
      store.split(.right)
    }
    .menuStyle(.button)
    .menuIndicator(.hidden)
    .buttonStyle(ToolbarButtonStyle(iconOnly: true))
    .contextMenu { menuItems }
    .hint("New pane", action: "panes.split-right")
  }

  @ViewBuilder
  private var menuItems: some View {
    let keys = keyboard.preferences.keys

    Button(keys.titled("Split right", "panes.split-right"), systemImage: "rectangle.split.2x1") {
      store.split(.right)
    }
    .disabled(!store.canSplit(.right))

    Button(keys.titled("Split down", "panes.split-down"), systemImage: "rectangle.split.1x2") {
      store.split(.down)
    }
    .disabled(!store.canSplit(.down))

    Divider()

    Button(keys.titled("Pane map", "panes.map"), systemImage: "square.grid.2x2") {
      PaneMap.shared.toggle()
    }
  }
}
