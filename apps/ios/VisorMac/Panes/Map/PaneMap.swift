import AppKit
import Observation
import VisorKit

@Observable
final class PaneMap {
  static let shared = PaneMap(store: .shared)

  private let store: PaneStore
  private(set) var open = false
  private var picked: PaneID?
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
    store.canvas?.rememberKeys()
    picked = store.keyed ?? store.shown.focused
    open = true
  }

  // oxlint-disable-next-line visor/comments -- the map's view outlives `open` by its fade
  /// The map's view stays for its fade, so the keys go back now and not when the view leaves.
  func close() {
    guard open else { return }

    open = false
    keys?.giveBack()
  }

  func returnKeys() { store.canvas?.giveKeys(to: store.shown.focused) }

  func select(_ pane: PaneID) { picked = pane }

  func go(to pane: PaneID) {
    open = false

    if store.floats(pane) { PaneWindows.shared.raise(pane) } else { store.focus(pane) }
  }

  func leave() {
    if let selection { go(to: selection) }
  }

  func step(_ by: Int) {
    let panes = panes

    guard let at = selection.flatMap(panes.firstIndex) else { return }

    picked = panes[(at + by + panes.count) % panes.count]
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
    } else if let next = workspace.frames(in: store.bounds).neighbor(of: from, side, recent: workspace.focusOrder) {
      picked = next
    } else if side == .down, let first = floating.first {
      picked = first
    }
  }

  func press(_ chord: KeyChord) {
    guard open else { return }

    let panes = panes
    let vim = Keyboard.shared.preferences.vim
    let held = chord.mod || chord.ctrl || chord.alt

    switch chord.key {
    case "Escape": close()
    case "Enter": leave()
    case "Tab": step(chord.shift ? -1 : 1)
    case "ArrowLeft": move(.left)
    case "ArrowRight": move(.right)
    case "ArrowUp": move(.up)
    case "ArrowDown": move(.down)
    case "h" where vim && !held: move(.left)
    case "l" where vim && !held: move(.right)
    case "k" where vim && !held: move(.up)
    case "j" where vim && !held: move(.down)
    default:
      if !held, let number = Int(chord.key), panes.indices.contains(number - 1) { go(to: panes[number - 1]) }
    }
  }
}
