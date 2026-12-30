import AppKit
import VisorKit

// oxlint-disable-next-line visor/comments -- AppKit hands out queued keys before SwiftUI builds the page, so what's typed while a pane is on its way is kept and typed into it after
final class PaneKeyHold {
  private unowned let store: PaneStore
  private weak var window: NSWindow?
  private(set) var pane: PaneID?
  private weak var before: NSResponder?
  private var kept: [NSEvent] = []
  private var watch: NSKeyValueObservation?

  init(_ store: PaneStore) { self.store = store }

  func start(for pane: PaneID, in window: NSWindow?) {
    guard let window else { return }

    self.pane = pane
    self.window = window
    before = window.firstResponder
    watch = window.observe(\.firstResponder) { [weak self] _, _ in
      MainActor.assumeIsolated { self?.typeIfLanded() }
    }
  }

  func takes(_ event: NSEvent) -> Bool {
    guard let pane, event.window === window,
      event.modifierFlags.isDisjoint(with: [.command, .control, .option])
    else { return false }

    guard store.chrome, store.shown.focused == pane, !typesElsewhere(than: pane) else {
      stop()

      return false
    }

    kept.append(event)

    return true
  }

  func stop() {
    pane = nil
    watch = nil
    kept = []
  }

  private func typesElsewhere(than pane: PaneID) -> Bool {
    guard let text = window?.firstResponder as? NSTextView else { return false }

    return text !== before && !holdsKeys(pane)
  }

  private func holdsKeys(_ pane: PaneID) -> Bool { store.canvas?.holdsKeys(pane) == true }

  private func typeIfLanded() {
    guard let pane, holdsKeys(pane),
      store.models[pane]?.picking != true || window?.firstResponder is NSTextView
    else { return }

    let typed = kept

    stop()

    for event in typed.reversed() { NSApp.postEvent(event, atStart: true) }
  }
}
