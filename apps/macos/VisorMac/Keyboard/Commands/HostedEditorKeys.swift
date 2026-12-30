import AppKit
import VisorKit

extension KeyMonitor {
  func run(_ action: String) {
    guard KeyMap.action(action)?.appOwnsInEditor == true, let command = commands?.command(action), command.enabled,
      case .run = command.doing
    else { return }

    reset()
    command.run()
  }

  // oxlint-disable-next-line visor/comments -- WebKit gives a page every key before the menu, so the app's keys run here, or the editor's page would open its own palette or finder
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
