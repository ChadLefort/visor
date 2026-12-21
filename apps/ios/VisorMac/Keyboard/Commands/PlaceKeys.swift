import AppKit
import VisorKit

extension KeyCommands {
  func placeAction(_ id: String) -> KeyCommand? {
    switch id {
    case "app.find-files": finder(.files)
    case "app.search-code": finder(.grep)
    case "app.replace-code": code(.replace)
    case "app.terminal": terminal
    case "leader.go-top-bar": row(.topBar)
    case "leader.go-run-header": row(.runHeader)
    case "leader.go-conversation-toolbar": conversationKeys == nil ? nil : row(.pageTools)
    default: nil
    }
  }

  var onCode: Bool {
    let docked = PaneStore.shared.docked

    return docked.isPage && app.place(in: docked) == .code
  }

  func finder(_ kind: CodeFinderState.PickerKind) -> KeyCommand {
    KeyCommand(
      doing: .run {
        app.paletteOpen = false
        keyboard.guideOpen = false
        CodeFinderState.shared.toggle(kind)
      }, enabled: onCode)
  }

  func code(_ command: EditorCommand) -> KeyCommand {
    KeyCommand(doing: .run { CodeSession.focused.run(command) }, enabled: onCode)
  }

  private func row(_ row: VimControlRow) -> KeyCommand {
    let window = window

    return KeyCommand(
      doing: .run { VimControls.shared.land(on: row, in: window) }, enabled: VimControls.shared.offers(row, in: window))
  }

  private var terminal: KeyCommand {
    let store = PaneStore.shared
    let open = store.shown.panes.first { pane in
      if case .terminal? = store.models[pane]?.showing { true } else { false }
    }
    let place = shellPlace

    return KeyCommand(
      doing: .run {
        if let open { return store.jump(open) }

        guard let pane = store.open(.down, beside: store.shown.focused) else { return NSSound.beep() }

        store.models[pane]?.show(TerminalPaneModel(in: place))
      }, enabled: store.keyed == nil && !onCode)
  }

  private var shellPlace: PaneShellPlace {
    if let checkout = conversation?.checkout { return .folder(checkout) }

    return .home
  }
}
