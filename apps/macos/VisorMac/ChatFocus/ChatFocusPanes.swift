import SwiftUI
import VisorKit

struct ChatFocusPanes: ViewModifier {
  private struct Spot: Equatable {
    let workspace: String
    let pane: PaneID
  }

  @Environment(PaneStore.self) private var store
  @Environment(Keyboard.self) private var keyboard
  @State private var maximized: PaneID?

  func body(content: Content) -> some View {
    content
      .toolbar(keyboard.focusing ? .hidden : .automatic, for: .windowToolbar)
      .onChange(of: keyboard.focusing) { _, on in
        if on { maximize(store) } else { restore(store) }
      }
      .onChange(of: Spot(workspace: store.shownID, pane: store.shown.focused)) {
        if keyboard.focusing { keyboard.focus(false) }
      }
  }

  private func maximize(_ store: PaneStore) {
    guard store.shown.maximized == nil, store.shown.panes.count > 1 else { return }

    store.toggleMaximized(keys: false)
    maximized = store.shown.maximized
  }

  private func restore(_ store: PaneStore) {
    guard let pane = maximized else { return }

    maximized = nil

    if let at = store.workspaces.firstIndex(where: { $0.maximized == pane }) {
      store.workspaces[at].toggleMaximized(pane)
    }
  }
}
