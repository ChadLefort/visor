import SwiftUI
import VisorKit

enum PaneKeys {
  private static let sides: [String: PaneSide] = ["left": .left, "right": .right, "up": .up, "down": .down]
  private static let numbered = "panes.go-"
  private static let editorOwned: Set<String> = [
    "nav.split-right", "leader.split-right", "nav.split-below", "leader.split-below", "nav.pane-close",
    "leader.close-pane", "nav.pane-other", "leader.other-pane",
  ]
  private static let always: Set<String> = [
    "panes.split-right", "panes.split-down", "panes.float", "panes.new-workspace", "panes.map", "panes.back",
    "panes.forward",
  ]

  static func command(_ id: String) -> KeyCommand? {
    let store = PaneStore.shared

    if editorOwned.contains(id), onCode(store) { return nil }

    if id == "panes.map" { return run { PaneMap.shared.toggle() } }

    if id == "leader.go-conversation" { return store.chrome ? run { store.focus(store.shown.focused) } : nil }

    if let (action, side) = sided(id) { return sideAction(action, side, store) }

    if id.hasPrefix(numbered), let number = Int(id.dropFirst(numbered.count)) {
      return run(store.chrome && number <= store.shown.panes.count) {
        PaneMap.shared.close()
        store.focusNumber(number)
      }
    }

    return paneAction(id, store) ?? workspaceAction(id, store)
  }

  static func claims(_ id: String) -> Bool {
    id == "panes.reopen" ? PaneStore.shared.canReopen : always.contains(id) || PaneStore.shared.chrome
  }

  // oxlint-disable-next-line visor/comments -- a macOS menu item carries one key equivalent
  /// A menu item has one key, which is a pane action's first. Its other keys are answered here.
  static func second(_ chord: KeyChord) -> Bool {
    let keys = Keyboard.shared.preferences.keys
    let action = KeyMap.actions.first {
      $0.group == "panes" && claims($0.id) && keys.sequences($0.id).dropFirst().contains([chord])
    }

    guard let action, let command = command(action.id), command.enabled else { return false }

    command.run()

    return true
  }

  static func staysInWindow(_ id: String) -> Bool {
    PaneStore.shared.keyed != nil && ["panes.close", "panes.maximize"].contains(id)
  }

  static func free(_ action: String?, in keys: KeyMap) -> String? {
    guard let action, let chord = chord(action, keys) else { return action }

    let taken = KeyMap.actions.contains { $0.group == "panes" && claims($0.id) && chord == Self.chord($0.id, keys) }

    return taken ? nil : action
  }

  // oxlint-disable-next-line visor/comments -- the shared key map gives one chord to an editor split key and a window area key
  /// The shared keys give some chords two meanings by page: the editor's own splits on Code, the window's areas
  /// elsewhere. Where both match what was pressed, the one whose page is showing is the one meant.
  static func scoped<Found>(_ found: [Found], action: (Found) -> KeyAction, sequence: (Found) -> [KeyChord]) -> [Found]
  {
    let code = onCode(.shared)
    let live = { (page: String?) in page == "code" ? code : page == "outside-code" ? !code : true }

    return found.filter { entry in
      live(action(entry).page)
        || !found.contains { live(action($0).page) && sequence($0) == sequence(entry) }
    }
  }

  private static func onCode(_ store: PaneStore) -> Bool {
    store.active.isPage && store.app.place(in: store.active) == .code
  }

  private static func sided(_ id: String) -> (String, PaneSide)? {
    for prefix in ["panes.focus-", "panes.grow-", "panes.move-", "nav.pane-"] where id.hasPrefix(prefix) {
      if let side = sides[String(id.dropFirst(prefix.count))] { return (prefix, side) }
    }

    return nil
  }

  private static func sideAction(_ action: String, _ side: PaneSide, _ store: PaneStore) -> KeyCommand? {
    switch action {
    case "panes.focus-":
      let pane = store.neighbor(side)

      return run(pane != nil) {
        if let pane { store.focus(pane) }
      }
    case "panes.grow-": return run(store.keyed == nil && store.canGrow(side)) { store.grow(side) }
    case "panes.move-": return run(store.keyed == nil && store.canMove(side)) { store.move(side) }
    default: return vim(side, store)
    }
  }

  // oxlint-disable-next-line visor/comments -- the panes are drawn over the split view, outside its columns
  /// Vim's window keys. The panes are drawn over the split view, so its columns know nothing of them: from the
  /// sidebar the way right is into the focused pane, and from the leftmost pane the way left is the sidebar.
  private static func vim(_ side: PaneSide, _ store: PaneStore) -> KeyCommand? {
    guard store.chrome, store.keyed == nil, let canvas = store.canvas else { return nil }

    guard canvas.holdsKeys else { return side == .right ? run { store.focus(store.shown.focused) } : nil }

    if let next = store.neighbor(side) { return run { store.focus(next) } }

    return run(side == .left && Keyboard.shared.columns != .detailOnly) { PaneFocus.focus(.sidebar) }
  }

  private static func chord(_ action: String, _ keys: KeyMap) -> KeyChord? {
    keys.sequences(action).first { $0.count == 1 }?.first
  }

  private static func run(_ enabled: Bool = true, _ action: @escaping () -> Void) -> KeyCommand {
    KeyCommand(doing: .run(action), enabled: enabled)
  }

  private static func windowAction(_ id: String, _ pane: PaneID) -> KeyCommand? {
    let windows = PaneWindows.shared

    return switch id {
    case "panes.split-right", "nav.split-right", "leader.split-right": run { windows.dock(pane, splitting: .right) }
    case "panes.split-down", "nav.split-below", "leader.split-below": run { windows.dock(pane, splitting: .down) }
    case "panes.close", "nav.pane-close", "leader.close-pane": run { windows.close(pane) }
    case "panes.maximize": run { windows.zoom(pane) }
    case "panes.float": run { windows.dock(pane) }
    default: nil
    }
  }

  private static func paneAction(_ id: String, _ store: PaneStore) -> KeyCommand? {
    if let pane = store.keyed, let command = windowAction(id, pane) { return command }

    let many = store.shown.panes.count > 1

    return switch id {
    case "panes.split-right", "nav.split-right", "leader.split-right":
      run(store.canSplit(.right) || store.active.origin != nil) { store.split(.right) }
    case "panes.split-down", "nav.split-below", "leader.split-below":
      run(store.canSplit(.down) || store.active.origin != nil) { store.split(.down) }
    case "panes.close", "nav.pane-close", "leader.close-pane":
      run(store.chrome) { store.close(PaneMap.shared.selection) }
    case "panes.reopen": run(store.canReopen) { store.reopen() }
    case "panes.previous": run(many) { store.focusStep(-1) }
    case "panes.next": run(many) { store.focusStep(1) }
    case "nav.pane-other", "leader.other-pane": run(many) { store.focusOther() }
    case "panes.maximize":
      run(many) {
        PaneMap.shared.leave()
        store.toggleMaximized()
      }
    case "panes.float": run(PaneWindows.shared.room) { PaneWindows.shared.float(store.shown.focused) }
    case "panes.even": run(many) { store.evenAll() }
    default: nil
    }
  }

  private static func workspaceAction(_ id: String, _ store: PaneStore) -> KeyCommand? {
    let many = store.workspaces.count > 1

    return switch id {
    case "panes.new-workspace":
      run(store.workspaces.count < PaneLimits.shared.workspaces) { _ = store.newWorkspace() }
    case "panes.previous-workspace": run(many) { store.stepWorkspace(-1) }
    case "panes.next-workspace": run(many) { store.stepWorkspace(1) }
    default: nil
    }
  }
}
