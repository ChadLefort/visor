import SwiftUI
import VisorKit

extension KeyCommands {
  init(app: AppModel) {
    let values = PaneStore.shared.active.values

    self.init(
      app: app, keyboard: .shared, conversationKeys: values.conversationKeys, pageHistory: values.pageHistory)
  }
}

struct PaneCommands: Commands {
  let app: AppModel
  @Environment(\.openWindow) private var openWindow

  var body: some Commands {
    CommandMenu("Panes") {
      let store = PaneStore.shared

      item("Split Right", "panes.split-right")
      item("Split Down", "panes.split-down")
      item(store.shown.maximized == nil || store.keyed != nil ? "Maximize Pane" : "Restore Panes", "panes.maximize")
      item(store.keyed == nil ? "Move Pane to Own Window" : "Dock Pane", "panes.float")
      item("Even Out Panes", "panes.even")
      item("Pane Map", "panes.map")

      Divider()

      item("Close Pane", "panes.close")

      Button("Close Other Panes") { store.closeOthers(store.shown.focused) }
        .disabled(app.signedOut || store.shown.panes.count == 1)

      item("Reopen Closed Pane", "panes.reopen")

      Divider()

      item("Back in Pane", "panes.back")
      item("Forward in Pane", "panes.forward")

      Divider()

      focusing(store)

      Divider()

      Menu("Move Pane") {
        item("Left", "panes.move-left")
        item("Right", "panes.move-right")
        item("Up", "panes.move-up")
        item("Down", "panes.move-down")
      }

      Menu("Resize Pane") {
        item("Edge Left", "panes.grow-left")
        item("Edge Right", "panes.grow-right")
        item("Edge Up", "panes.grow-up")
        item("Edge Down", "panes.grow-down")
      }

      Divider()

      item("New Workspace", "panes.new-workspace")
      item("Previous Workspace", "panes.previous-workspace")
      item("Next Workspace", "panes.next-workspace")
    }
  }

  @ViewBuilder
  private func focusing(_ store: PaneStore) -> some View {
    item("Previous Pane", "panes.previous")
    item("Next Pane", "panes.next")
    item("Pane to the Left", "panes.focus-left")
    item("Pane to the Right", "panes.focus-right")
    item("Pane Above", "panes.focus-up")
    item("Pane Below", "panes.focus-down")

    ForEach(1...PaneLimits.shared.panes, id: \.self) { number in
      if number <= store.shown.panes.count, store.chrome { item("Pane \(number)", "panes.go-\(number)") }
    }
  }

  // oxlint-disable-next-line visor/comments -- macOS menus work with no window open
  /// A menu works with the window closed too, so it brings the window back first, unless the key is for a floating
  /// pane's window alone. The command is read first, while it still knows which window had the keys.
  private func item(_ title: String, _ action: String) -> some View {
    let commands = KeyCommands(app: app)

    return Button(title) {
      let command = commands.command(action)

      if !PaneKeys.staysInWindow(action) { openWindow(id: VisorWindow.main) }

      command?.run()
    }
    .shortcut(PaneKeys.claims(action) ? action : nil, in: Keyboard.shared.preferences.keys)
    .disabled(app.signedOut || commands.command(action)?.enabled != true)
  }
}
