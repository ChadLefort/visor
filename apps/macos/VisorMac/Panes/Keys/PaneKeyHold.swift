import AppKit
import VisorKit

// oxlint-disable-next-line visor/comments -- AppKit hands out queued keys before SwiftUI's next pass builds the page
/// Keeps what is typed while a pane is still on its way to the screen and the old tab's box has the keys, and types it
/// into the pane once it has them.
final class PaneKeyHold {
  private unowned let canvas: PaneCanvasView
  private var pane: PaneID?
  private weak var before: NSResponder?
  private var kept: [NSEvent] = []
  private var watch: NSKeyValueObservation?

  init(_ canvas: PaneCanvasView) { self.canvas = canvas }

  func start(for pane: PaneID) {
    guard let window = canvas.window else { return }

    self.pane = pane
    before = window.firstResponder
    watch = window.observe(\.firstResponder) { [weak self] _, _ in
      MainActor.assumeIsolated { self?.typeIfLanded() }
    }
  }

  func takes(_ event: NSEvent) -> Bool {
    guard let pane, event.window === canvas.window,
      event.modifierFlags.isDisjoint(with: [.command, .control, .option])
    else { return false }

    guard canvas.store.shown.focused == pane, !typesElsewhere(than: pane) else {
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
    guard let text = canvas.window?.firstResponder as? NSTextView else { return false }

    return text !== before && !canvas.holdsKeys(pane)
  }

  private func typeIfLanded() {
    guard let pane, canvas.holdsKeys(pane),
      canvas.store.models[pane]?.picking != true || canvas.window?.firstResponder is NSTextView
    else { return }

    let typed = kept

    stop()

    for event in typed.reversed() { NSApp.postEvent(event, atStart: true) }
  }
}
