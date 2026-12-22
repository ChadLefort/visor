import SwiftUI
import VisorKit

enum PaneKeys {
  private static let sides: [String: PaneSide] = ["left": .left, "right": .right, "up": .up, "down": .down]
  private static let numbered = "panes.tab-"
  private static let editorOwned: Set<String> = [
    "nav.split-right", "leader.split-right", "nav.split-below", "leader.split-below", "nav.pane-close",
    "leader.close-pane", "nav.pane-other", "leader.other-pane",
  ]
  private static let always: Set<String> = [
    "panes.split-right", "panes.split-down", "panes.float", "panes.new-tab", "panes.map", "panes.back",
    "panes.forward", "panes.change-content",
  ]

  static func command(_ id: String) -> KeyCommand? {
    let store = PaneStore.shared

    if editorOwned.contains(id), onCode(store) { return nil }

    if id == "panes.map" { return run { PaneMap.shared.toggle() } }

    if id == "leader.go-conversation" { return store.chrome ? run { store.jump(store.shown.focused) } : nil }

    if let (action, side) = sided(id) { return sideAction(action, side, store) }

    if id.hasPrefix(numbered), let number = Int(id.dropFirst(numbered.count)) {
      return run(number <= store.outline.tabs.count) {
        PaneMap.shared.close()
        store.showTab(number)
      }
    }

    return paneAction(id, store) ?? tabAction(id, store)
  }

  static func claims(_ id: String) -> Bool {
    if id == "panes.reopen" { return PaneStore.shared.canReopen }

    if always.contains(id) || PaneStore.shared.chrome { return true }

    return (PaneStore.shared.keyed != nil || PaneMap.shared.open) && ["panes.close", "panes.maximize"].contains(id)
  }

  // oxlint-disable-next-line visor/comments -- a macOS menu item carries one key equivalent, and SwiftUI refreshes its enabled state only when the menu opens
  /// A menu item has one key, which is a pane action's first. Its other keys are answered here, and so is every key
  /// of an action with a side, as the menu still offers the sides of the pane that was focused when it last opened.
  static func answers(_ chord: KeyChord) -> Bool {
    if chord.mod, chord.ctrl, chord.shift, !chord.alt, let side = Self.arrow(chord.key) {
      let store = PaneStore.shared

      guard store.keyed == nil, store.canGrow(side) else { return false }

      store.grow(side, fast: true)

      return true
    }

    let keys = Keyboard.shared.preferences.keys
    let action = KeyMap.actions.first {
      $0.group == "panes" && claims($0.id)
        && keys.sequences($0.id).dropFirst(sided($0.id) == nil ? 1 : 0).contains([chord])
    }

    guard let action, let command = command(action.id), command.enabled else { return false }

    command.run()

    return true
  }

  private static func arrow(_ key: String) -> PaneSide? {
    switch key {
    case "ArrowLeft": .left
    case "ArrowRight": .right
    case "ArrowUp": .up
    case "ArrowDown": .down
    default: nil
    }
  }

  static func staysInWindow(_ id: String) -> Bool {
    PaneStore.shared.keyed != nil
      && ["panes.close", "panes.maximize", "panes.back", "panes.forward", "panes.float"].contains(id)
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
      let inside = store.active.rexWindow?.canMoveFocus(side) == true
      let pane = store.keyed == nil ? store.neighbor(side) : nil

      return run(inside || pane != nil) {
        if store.active.rexWindow?.moveFocus(side) == true { return }

        if let pane {
          store.models[pane]?.rexWindow?.enter(from: Self.opposite(side))
          store.focus(pane)
        }
      }
    case "panes.grow-": return run(store.keyed == nil && store.canGrow(side)) { store.grow(side) }
    case "panes.move-": return run(store.keyed == nil && store.canMove(side)) { store.move(side) }
    default: return vim(side, store)
    }
  }

  // oxlint-disable-next-line visor/comments -- a live Rex terminal pane handles Ctrl-H/J/K/L directly if KeyMonitor passes it through
  /// Moves focus across nested Rex panes first, then across neighbouring Visor panes or the sidebar at the edge.
  @discardableResult
  static func navigate(_ side: PaneSide) -> Bool {
    let store = PaneStore.shared

    if store.active.rexWindow?.moveFocus(side) == true { return true }

    guard store.keyed == nil, let window = store.canvas?.window ?? PaneWindows.main ?? NSApp.keyWindow else {
      return false
    }

    if store.chrome, store.outline.shown.maximized == nil, let next = store.neighbor(side) {
      store.models[next]?.rexWindow?.enter(from: opposite(side))
      store.jump(next)

      return true
    }

    if side == .left, Keyboard.shared.columns != .detailOnly, Keyboard.shared.preferences.vim {
      store.canvas?.rememberKeys()
      PaneFocus.focus(Keyboard.shared.sidebarShown ? .sidebar : .rail, in: window)

      return true
    }

    return false
  }

  // oxlint-disable-next-line visor/comments -- the panes are drawn over the split view, outside its columns
  /// Vim's window keys. The panes are drawn over the split view, so its columns know nothing of them: from the
  /// sidebar the way right is into the focused pane, and from the leftmost pane the way left is the sidebar.
  private static func vim(_ side: PaneSide, _ store: PaneStore) -> KeyCommand? {
    if store.active.rexWindow?.canMoveFocus(side) == true {
      return run { _ = store.active.rexWindow?.moveFocus(side) }
    }

    if let floating = store.keyed {
      guard Keyboard.shared.preferences.vim, let window = PaneWindows.shared.floatingWindow(for: floating) else {
        return nil
      }

      return BrowserFocus.move(side, in: window).map { run(true, $0) }
    }

    guard let window = store.canvas?.window ?? PaneWindows.main ?? NSApp.keyWindow else { return nil }

    if PaneFocus.inRail(in: window) {
      guard side == .right else { return nil }

      return run {
        if Keyboard.shared.sidebarShown {
          PaneFocus.focus(.sidebar, in: window)
        } else if store.chrome {
          store.jump(Self.edgePane(.left, in: store))
        } else {
          PaneFocus.focus(.content, in: window)
        }
      }
    }

    if PaneFocus.inSidebar(in: window) {
      if side == .left {
        return run { PaneFocus.focus(.rail, in: window) }
      }

      guard side == .right else { return nil }

      return run {
        if store.chrome {
          store.jump(Self.edgePane(.left, in: store))
        } else {
          PaneFocus.focus(.content, in: window)
        }
      }
    }

    if PaneFocus.inInspector(in: window) {
      guard side == .left else { return nil }

      return run {
        if store.chrome {
          store.jump(Self.edgePane(.right, in: store))
        } else {
          PaneFocus.focus(.content, in: window)
        }
      }
    }

    if Keyboard.shared.preferences.vim, let move = BrowserFocus.move(side, in: window) { return run(true, move) }

    if store.chrome, store.outline.shown.maximized == nil, let next = store.neighbor(side) {
      return run {
        store.models[next]?.rexWindow?.enter(from: Self.opposite(side))
        store.jump(next)
      }
    }

    if side == .left, Keyboard.shared.columns != .detailOnly, Keyboard.shared.preferences.vim {
      return run {
        store.canvas?.rememberKeys()
        PaneFocus.focus(Keyboard.shared.sidebarShown ? .sidebar : .rail, in: window)
      }
    }

    if BrowserFocus.keys(window.firstResponder) != nil { return nil }

    return store.outline.shown.panes.count > 1 || BrowserFocus.editsAddress(in: window) ? run {} : nil
  }

  private static func edgePane(_ edge: PaneSide, in store: PaneStore) -> PaneID {
    if store.outline.shown.maximized != nil { return store.shown.focused }

    let frames = store.shown.frames(in: store.bounds).panes

    guard !frames.isEmpty else { return store.shown.focused }

    let focused = store.shown.focused

    if edge == .left, let minX = frames.values.map(\.minX).min() {
      if let frame = frames[focused], frame.minX <= minX + 2 { return focused }

      let leftEdge = store.shown.focusOrder.first { pane in frames[pane].map { $0.minX <= minX + 2 } == true }

      return leftEdge ?? focused
    }

    if edge == .right, let maxX = frames.values.map(\.maxX).max() {
      if let frame = frames[focused], frame.maxX >= maxX - 2 { return focused }

      let rightEdge = store.shown.focusOrder.first { pane in frames[pane].map { $0.maxX >= maxX - 2 } == true }

      return rightEdge ?? focused
    }

    return focused
  }

  private static func opposite(_ side: PaneSide) -> PaneSide {
    switch side {
    case .left: .right
    case .right: .left
    case .up: .down
    case .down: .up
    }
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
    case "panes.change-content": run(PaneStore.shared.canChangeContent(pane)) { PaneStore.shared.changeContent(pane) }
    default: nil
    }
  }

  private static func paneAction(_ id: String, _ store: PaneStore) -> KeyCommand? {
    if let pane = store.keyed, let command = windowAction(id, pane) { return command }

    let many = store.outline.shown.panes.count > 1

    return switch id {
    case "panes.split-right", "nav.split-right", "leader.split-right":
      run(store.canSplit(.right) || store.active.origin != nil) { store.split(.right) }
    case "panes.split-down", "nav.split-below", "leader.split-below":
      run(store.canSplit(.down) || store.active.origin != nil) { store.split(.down) }
    case "panes.close", "nav.pane-close", "leader.close-pane":
      run(store.chrome || (PaneMap.shared.open && !store.floating.isEmpty)) {
        let picked = PaneMap.shared.selection

        if store.chrome || picked.map(store.floats) == true { store.close(picked) }
      }
    case "panes.reopen": run(store.canReopen) { store.reopen() }
    case "panes.previous": run(many) { store.focusStep(-1) }
    case "panes.next": run(many) { store.focusStep(1) }
    case "nav.pane-other", "leader.other-pane": run(many) { store.focusOther() }
    case "panes.maximize":
      run(many || (PaneMap.shared.open && !store.floating.isEmpty)) {
        let picked = PaneMap.shared.selection

        if let picked, store.floats(picked) {
          PaneMap.shared.close()
          PaneWindows.shared.raise(picked)
          PaneWindows.shared.zoom(picked)
        } else if store.outline.shown.panes.count > 1 {
          PaneMap.shared.leave()
          store.toggleMaximized()
        }
      }
    case "panes.float": run(PaneWindows.shared.room) { PaneWindows.shared.float(store.shown.focused) }
    case "panes.even": run(many) { store.evenAll() }
    case "panes.change-content":
      run(store.canChangeContent()) {
        PaneMap.shared.close()
        store.changeContent()
      }
    default: nil
    }
  }

  private static func tabAction(_ id: String, _ store: PaneStore) -> KeyCommand? {
    let many = store.outline.tabs.count > 1

    return switch id {
    case "panes.new-tab": run(store.outline.tabs.count < PaneLimits.shared.workspaces) { _ = store.newTab() }
    case "panes.rename-tab": run(store.chrome) { store.renamingTab = store.shownID }
    case "panes.last-tab": run(many) { store.showTab(store.outline.tabs.count) }
    case "panes.previous-tab": run(many) { store.stepTab(-1) }
    case "panes.next-tab": run(many) { store.stepTab(1) }
    default: nil
    }
  }
}
