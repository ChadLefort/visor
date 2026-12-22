import AppKit
import VisorKit

extension KeyMonitor {
  /// Runs a key the app owns that the Code editor's page read, as only the page knows the editor's Vim mode.
  func run(_ action: String) {
    guard KeyMap.action(action)?.appOwnsInEditor == true, let command = commands?.command(action), command.enabled,
      case .run = command.doing
    else { return }

    reset()
    command.run()
  }

  // oxlint-disable-next-line visor/comments -- WebKit gives a page every key, ⌘ keys too, before the menu sees them
  /// A key the shared bindings give the app, pressed in the Code editor's web view, runs here, where WebKit would
  /// hand it to the page first and the page would open its own palette or finder; the editor keeps the rest.
  func handleHostedEditorKey(_ event: NSEvent) -> Answer? {
    guard let commands, let window = event.window, window.firstResponder is CodeEditorWebView,
      let chord = KeyChord(event), chord.held, pressed.isEmpty
    else { return nil }

    let vim = commands.keyboard.preferences.vim
    let owned = KeyMap.actions.filter { action in
      action.appOwnsInEditor && (vim || !Self.groups.contains(action.group))
        && commands.keyboard.preferences.keys.sequences(action.id).contains([chord])
    }

    if let command = owned.lazy.compactMap({ commands.command($0.id) }).first(where: \.enabled) {
      reset()

      if !owned.contains(where: { Self.lands($0.id) }) { VimFocus.shared.liftLanding() }

      switch command.doing {
      case .run: command.run()
      case .press(let motion): return .press(motion)
      }

      return .take
    }

    guard !owned.isEmpty, NSApp.mainMenu?.performKeyEquivalent(with: event) == true else { return nil }

    reset()
    VimFocus.shared.liftLanding()

    return .take
  }
}
