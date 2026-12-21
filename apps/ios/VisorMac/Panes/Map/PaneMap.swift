import AppKit
import Observation
import VisorKit

@Observable
final class PaneMap {
  static let shared = PaneMap(store: .shared)

  private let store: PaneStore
  private(set) var open = false
  private(set) var navigated = false
  private var picked: PaneID?
  @ObservationIgnored private var returnedFloating: PaneID?
  @ObservationIgnored weak var keys: PaneMapKeyView?

  init(store: PaneStore) { self.store = store }

  var panes: [PaneID] { store.shown.panes + store.floating.map(\.pane) }

  var selection: PaneID? {
    guard open else { return nil }

    return picked.flatMap { panes.contains($0) ? $0 : nil } ?? store.shown.focused
  }

  func toggle() {
    if open { close() } else { show() }
  }

  func show() {
    store.app.paletteOpen = false
    Keyboard.shared.guideOpen = false
    store.app.compose = nil
    store.canvas?.rememberKeys()
    returnedFloating = store.keyed
    picked = store.keyed ?? store.shown.focused
    navigated = false
    open = true

    if returnedFloating != nil { PaneWindows.shared.focus(nil) }
  }

  // oxlint-disable-next-line visor/comments -- the map's view outlives `open` by its fade
  /// The map's view stays for its fade, so the keys go back now and not when the view leaves.
  func close() {
    guard open else { return }

    let floated = returnedFloating

    returnedFloating = nil
    open = false

    if let floated, store.floats(floated) {
      PaneWindows.shared.focus(floated)
    } else {
      keys?.giveBack()
    }
  }

  func returnKeys() { store.canvas?.giveKeys(to: store.shown.focused) }

  func select(_ pane: PaneID) {
    picked = pane
    navigated = true
  }

  func go(to pane: PaneID) {
    open = false
    returnedFloating = nil

    if store.floats(pane) {
      PaneWindows.shared.raise(pane)
    } else {
      store.focus(pane)

      if store.canvas == nil || keys?.holdsKeys == true { keys?.giveBack() }
    }
  }

  func leave() {
    if let selection { go(to: selection) }
  }

  func step(_ by: Int) {
    let panes = panes

    guard let at = selection.flatMap(panes.firstIndex) else { return }

    picked = panes[(at + by + panes.count) % panes.count]
    navigated = true
  }

  func move(_ side: PaneSide) {
    guard let from = selection else { return }

    let workspace = store.shown
    let floating = store.floating.map(\.pane)

    if let at = floating.firstIndex(of: from) {
      switch side {
      case .up: picked = workspace.focused
      case .left: picked = floating[max(at - 1, 0)]
      case .right: picked = floating[min(at + 1, floating.count - 1)]
      case .down: break
      }
      navigated = true
    } else if let next = workspace.frames(in: store.bounds).neighbor(of: from, side, recent: workspace.focusOrder) {
      picked = next
      navigated = true
    } else if side == .down, let first = floating.first {
      picked = first
      navigated = true
    }
  }

  func press(_ chord: KeyChord) {
    guard open else { return }

    if Keyboard.shared.preferences.keys.sequences("panes.map").contains([chord]) {
      close()
      return
    }

    let panes = panes
    let held = chord.mod || chord.ctrl || chord.alt

    guard !held else { return }

    switch chord.key {
    case "Escape", "`": close()
    case "Enter": leave()
    case "Tab": step(chord.shift ? -1 : 1)
    case "ArrowLeft", "h": move(.left)
    case "ArrowRight", "l": move(.right)
    case "ArrowUp", "k": move(.up)
    case "ArrowDown", "j": move(.down)
    case "n": split(.right)
    case "N": split(.down)
    case "d": closeSelected()
    case "m": maximizeSelected()
    case "f": floatOrDockSelected()
    case "w": openTab()
    case "r": changeSelected()
    default:
      if let number = Int(chord.key), panes.indices.contains(number - 1) { go(to: panes[number - 1]) }
    }
  }

  private func split(_ side: PaneSide) {
    guard let target = selection else { return }

    if store.floats(target) {
      returnedFloating = nil
      open = false
      PaneWindows.shared.dock(target, splitting: side)
      return
    }

    if target != store.shown.focused { store.focus(target, keys: false) }

    returnedFloating = nil
    open = false

    if store.canSplit(side) || store.active.origin != nil { store.split(side) }
  }

  private func closeSelected() {
    let target = selection ?? store.shown.focused

    if store.chrome || store.floats(target) { store.close(target) }
  }

  private func maximizeSelected() {
    if let target = selection, store.floats(target) {
      close()
      PaneWindows.shared.raise(target)
      PaneWindows.shared.zoom(target)
    } else if store.shown.panes.count > 1 {
      leave()
      store.toggleMaximized()
    }
  }

  private func floatOrDockSelected() {
    guard let target = selection else { return }

    if store.floats(target) {
      returnedFloating = nil
      open = false
      PaneWindows.shared.dock(target)
    } else if PaneWindows.shared.room {
      returnedFloating = nil
      open = false
      PaneWindows.shared.float(target)
    }
  }

  private func changeSelected() {
    guard let target = selection, store.canChangeContent(target) else { return }

    if store.floats(target) {
      close()
      PaneWindows.shared.raise(target)
    } else {
      go(to: target)
    }

    store.changeContent(target)
  }

  private func openTab() {
    guard store.workspaces.count < PaneLimits.shared.workspaces else { return }

    returnedFloating = nil
    open = false
    _ = store.newTab()
  }
}
