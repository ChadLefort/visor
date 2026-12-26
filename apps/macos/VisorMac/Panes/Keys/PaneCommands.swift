import SwiftUI
import VisorKit

extension KeyCommands {
  init(app: AppModel) {
    let values = PaneStore.shared.active.values

    self.init(
      app: app, keyboard: .shared, conversationKeys: values.conversationKeys, gitKeys: values.gitKeys,
      diffKeys: values.diffKeys)
  }
}

struct PaneCommands: Commands {
  let app: AppModel
  var store = PaneStore.shared
  var keyboard = Keyboard.shared
  @Environment(\.openWindow) private var openWindow

  var body: some Commands {
    CommandMenu("Panes") {

      item("Split Right", "panes.split-right")
      item("Split Down", "panes.split-down")
      item(
        store.outline.shown.maximized == nil || store.keyed != nil ? "Maximize Pane" : "Restore Panes",
        "panes.maximize")
      item(store.keyed == nil ? "Move Pane to Own Window" : "Dock Pane", "panes.float")
      item("Even Out Panes", "panes.even")
      item("Change Pane Content…", "panes.change-content")
      item("Pane Map", "panes.map")

      Divider()

      item("Close Pane", "panes.close")

      Button("Close Other Panes") { store.closeOthers(store.outline.shown.focused) }
        .disabled(app.signedOut || store.outline.shown.panes.count == 1)

      item("Reopen Closed Pane", "panes.reopen")

      Divider()

      item("Back in Pane", "panes.back")
      item("Forward in Pane", "panes.forward")

      Divider()

      focusing()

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
    }

    CommandGroup(before: .windowList) {
      tabs(store)
    }
  }

  @ViewBuilder
  private func tabs(_ store: PaneStore) -> some View {
    item("New Tab", "panes.new-tab")
    item("Rename Tab…", "panes.rename-tab")
    item("Close Tab", "panes.close-tab")
    item("Previous Tab", "panes.previous-tab")
    item("Next Tab", "panes.next-tab")

    Divider()

    ForEach(Array(store.outline.tabs.enumerated()), id: \.element.id) { at, tab in
      item(store.tabLabel(tab), at < 8 ? "panes.tab-\(at + 1)" : "panes.last-tab")
    }

    if store.outline.tabs.count <= 8 { item("Last Tab", "panes.last-tab") }

    Divider()
  }

  @ViewBuilder
  private func focusing() -> some View {
    item("Previous Pane", "panes.previous")
    item("Next Pane", "panes.next")
    item("Pane to the Left", "panes.focus-left")
    item("Pane to the Right", "panes.focus-right")
    item("Pane Above", "panes.focus-up")
    item("Pane Below", "panes.focus-down")
  }

  // oxlint-disable-next-line visor/comments -- macOS menus work with no window open
  /// A menu works with the window closed too, so it brings the window back first, unless the key is for a floating
  /// pane's window alone. The command is read first, while it still knows which window had the keys.
  private func item(_ title: String, _ action: String) -> some View {
    let enabled = !app.signedOut && KeyCommands(app: app).command(action)?.enabled == true

    return Button(title) {
      let command = KeyCommands(app: app).command(action)

      if !PaneKeys.staysInWindow(action) { openWindow(id: VisorWindow.main) }

      command?.run()
    }
    .shortcut(PaneKeys.claims(action) ? action : nil, in: keyboard.preferences.keys)
    .disabled(!enabled)
  }
}
