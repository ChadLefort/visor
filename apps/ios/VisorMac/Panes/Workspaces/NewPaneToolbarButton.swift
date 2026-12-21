import SwiftUI
import VisorKit

struct NewPaneToolbarButton: View {
  var body: some View {
    let store = PaneStore.shared

    Menu {
      menuItems(store)
    } label: {
      Label("New Pane", systemImage: "plus")
    } primaryAction: {
      store.split(.right)
    }
    .menuStyle(.button)
    .menuIndicator(.hidden)
    .buttonStyle(ToolbarButtonStyle(iconOnly: true))
    .contextMenu { menuItems(store) }
    .hint("New pane", action: "panes.split-right")
  }

  @ViewBuilder
  private func menuItems(_ store: PaneStore) -> some View {
    let keys = Keyboard.shared.preferences.keys

    Button(title("Split Right", key: keys.labels("panes.split-right").first), systemImage: "rectangle.split.2x1") {
      store.split(.right)
    }
    .disabled(!store.canSplit(.right))

    Button(title("Split Down", key: keys.labels("panes.split-down").first), systemImage: "rectangle.split.1x2") {
      store.split(.down)
    }
    .disabled(!store.canSplit(.down))

    Divider()

    Button(title("Pane Map", key: keys.labels("panes.map").first), systemImage: "square.grid.2x2") {
      PaneMap.shared.toggle()
    }
  }

  private func title(_ label: String, key: String?) -> String {
    key.map { "\(label) (\($0))" } ?? label
  }
}
