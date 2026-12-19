import SwiftUI
import VisorKit

struct VisorCommands: Commands {
  let app: AppModel
  @Environment(\.openWindow) private var openWindow
  @FocusedValue(\.conversationKeys) private var conversationKeys
  @FocusedValue(\.pageHistory) private var pageHistory

  var body: some Commands {
    let commands = KeyCommands(
      app: app, keyboard: Keyboard.shared, conversationKeys: conversationKeys, pageHistory: pageHistory)
    let keys = Keyboard.shared.preferences.keys

    CommandGroup(replacing: .appSettings) {
      item("Settings…", "mac.settings", commands)
    }

    CommandGroup(replacing: .newItem) {
      item("New Chat", "mac.new-chat", commands)

      Button("Talk to Visor") { app.summonMascot() }
        .keyboardShortcut(TalkHotKey.label == nil ? nil : KeyboardShortcut(.space, modifiers: .option))
        .disabled(app.signedOut)
    }

    CommandGroup(replacing: .sidebar) {
      item("Command Menu", "app.palette", commands)
      item(Keyboard.shared.columns == .detailOnly ? "Show Sidebar" : "Hide Sidebar", "app.sidebar", commands)
      item(Keyboard.shared.focusing ? "Leave Focus" : "Focus Conversation", "app.focus", commands)
      item("Search Conversations", "app.filter", commands)
      item("Toggle Run Details", "app.details", commands)

      Divider()

      Toggle(
        "Vim Keys",
        isOn: Binding {
          Keyboard.shared.preferences.vim
        } set: { on in
          Task { await Keyboard.shared.setVim(on, app: app) }
        }
      )
      .disabled(app.signedOut || app.viewing != nil)

      Button("Show All Keys") { show { Keyboard.shared.guideOpen = true } }.disabled(app.signedOut)

      Divider()
    }

    InspectorCommands()

    CommandMenu("Go") {
      item("Back", "mac.back", commands)
      item("Forward", "mac.forward", commands)

      Divider()

      let groups = PlaceStore.shared.rail(app.dashboard?.sidebar, reachable: app.reachable)

      ForEach(Array(groups.enumerated()), id: \.offset) { index, group in
        if index > 0 { Divider() }

        ForEach(group) { place in
          Button(place.title) { show { app.show(place.path) } }
            .shortcut(place.view.flatMap { view in KeyMap.actions.first { $0.view == view }?.id }, in: keys)
        }
      }

      Button(Place.needs.title) { show { app.show(Place.needs.path) } }

      instances
    }
  }

  private func item(_ title: String, _ action: String, _ commands: KeyCommands) -> some View {
    let command = commands.command(action)

    return Button(title) { show { commands.command(action)?.run() } }
      .shortcut(action, in: Keyboard.shared.preferences.keys)
      .disabled(app.signedOut || command?.enabled != true)
  }

  @ViewBuilder
  private var instances: some View {
    let members = app.group.members

    if members.count > 1 {
      Divider()

      ForEach(Array(members.prefix(KeyMap.instanceSwitchLimit).enumerated()), id: \.element.url) { index, member in
        Button(member.name) { show { Task { await app.switchTo(member) } } }
          .keyboardShortcut(KeyEquivalent(Character("\(index + 1)")), modifiers: [.command, .option])
      }
    }
  }

  // oxlint-disable-next-line visor/comments -- macOS menus work with no window open
  // A menu works with the window closed too, so it brings the window back first.
  private func show(_ action: () -> Void) {
    openWindow(id: VisorWindow.main)
    action()
  }
}
