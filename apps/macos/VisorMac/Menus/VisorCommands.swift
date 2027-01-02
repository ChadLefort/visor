import SwiftUI
import VisorKit

struct VisorCommands: Commands {
  let app: AppModel
  var keyboard = Keyboard.shared
  @Environment(\.openWindow) private var openWindow

  private var unavailable: Bool {
    app.signedOut || app.localBackend.starting || app.localBackend.stopped || app.localBackend.failure != nil
  }

  var body: some Commands {
    #if DEBUG
      let _ = HitchMeter.body("VisorCommands")
    #endif
    let commands = KeyCommands(app: app)
    let keys = keyboard.preferences.keys

    CommandGroup(replacing: .appInfo) {
      Button("About Visor") {
        AboutVisor.show(app.showsLocalBackendControls ? app.ownDashboard?.newRelease : nil)
      }
    }

    CommandGroup(replacing: .appSettings) {
      item("Settings…", "mac.settings", commands)
    }

    CommandGroup(after: .appSettings) {
      if app.showsLocalBackendControls {
        let place = app.viewing == nil ? "" : " on This Mac"

        Divider()

        if app.localBackend.stopped || app.localBackend.failure != nil {
          backendItem("Start Backend\(place)", "mac.start-backend", commands)
        } else {
          backendItem("Restart Backend\(place)", "mac.restart-backend", commands)
          backendItem("Stop Backend\(place)", "mac.stop-backend", commands)
        }
      }
    }

    CommandGroup(replacing: .newItem) {
      item("New Chat", "mac.new-chat", commands)

      Button("Talk to Visor") { app.summonMascot() }
        .keyboardShortcut(TalkHotKey.label == nil ? nil : KeyboardShortcut(.space, modifiers: .option))
        .disabled(unavailable)

      Divider()

      Button("Capture Screenshot") {
        ComposerScreenshot.captureIntoFocused(app: app)
      }
      .keyboardShortcut("s", modifiers: [.command, .shift])
      .disabled(unavailable || !ComposerScreenshot.canCapture)
    }

    CommandGroup(replacing: .sidebar) {
      let paletteUsesK = keys.sequences("app.palette").first == [KeyChord(mod: true, key: "k")]

      item("Command Menu", "app.palette", commands, keyed: !(app.paletteOpen && paletteUsesK))
      item("Find File", "app.find-files", commands, keyed: commands.onCode)
      item("Search Code", "app.search-code", commands, keyed: commands.onCode)
      item("Toggle Sidebar", "app.sidebar", commands)
      item(keyboard.focusing ? "Leave Focus" : "Focus Conversation", "app.focus", commands)
      item("Search Conversations", "app.filter", commands)
      item("Toggle Run Details", "app.details", commands)
      item("Toggle Changes", "app.diff", commands)
      item("Toggle Browser", "app.browser", commands)
      item("Toggle Checklist", "mac.checklist", commands)
      item("Dictate", "app.dictate", commands)
      item("Open Terminal", "app.terminal", commands)

      Divider()

      Toggle(
        "Vim Keys",
        isOn: Binding {
          keyboard.preferences.vim
        } set: { on in
          Task { await keyboard.setVim(on, app: app) }
        }
      )
      .disabled(unavailable || app.viewing != nil)

      Button("Show All Keys") { show { keyboard.guideOpen = true } }.disabled(unavailable)

      Divider()
    }

    InspectorCommands()
    PaneCommands(app: app)

    CommandMenu("Go") {
      item("Back", "mac.back", commands)
      item("Forward", "mac.forward", commands)

      Divider()

      let groups = PlaceStore.shared.rail(app.dashboard?.sidebar, reachable: app.reachable)

      ForEach(Array(groups.enumerated()), id: \.offset) { index, group in
        if index > 0 { Divider() }

        ForEach(group) { place in
          Button(place.title) { show { app.show(place.path) } }
            .shortcut(
              PaneKeys.free(place.view.flatMap { view in KeyMap.actions.first { $0.view == view }?.id }, in: keys),
              in: keys)
        }
      }

      Button(Place.needs.title) { show { app.show(Place.needs.path) } }

      instances
    }

    CommandGroup(replacing: .help) {
      ForEach(HelpPage.all) { Link($0.label, destination: $0.url) }
    }
  }

  private func item(_ title: String, _ action: String, _ commands: KeyCommands, keyed: Bool = true) -> some View {
    let command = commands.command(action)
    let keys = keyboard.preferences.keys

    return Button(title) { show { commands.command(action)?.run() } }
      .shortcut(keyed ? PaneKeys.free(action, in: keys) : nil, in: keys)
      .disabled(unavailable || command?.enabled != true)
  }

  private func backendItem(_ title: String, _ action: String, _ commands: KeyCommands) -> some View {
    let command = commands.command(action)
    let keys = keyboard.preferences.keys

    return Button(title) { show { commands.command(action)?.run() } }
      .shortcut(PaneKeys.free(action, in: keys), in: keys)
      .disabled(command?.enabled != true)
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
  private func show(_ action: () -> Void) {
    if PaneWindows.main?.isVisible != true { openWindow(id: VisorWindow.main) }

    action()
  }
}
