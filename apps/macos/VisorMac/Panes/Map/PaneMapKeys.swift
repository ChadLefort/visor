import AppKit
import SwiftUI
import VisorKit

// oxlint-disable-next-line visor/comments -- SwiftUI focus doesn't take the keys from an AppKit view in a pane (terminal, editor, web page), so a view of the map's own does, and returns them
struct PaneMapKeys: NSViewRepresentable {
  let map: PaneMap

  func makeNSView(context: Context) -> PaneMapKeyView { PaneMapKeyView(map: map) }

  func updateNSView(_ view: PaneMapKeyView, context: Context) {
    if map.open { view.claim() }
  }
}

final class PaneMapKeyView: ClickThroughView {
  private let map: PaneMap
  private var saved: SavedFocus?

  init(map: PaneMap) {
    self.map = map
    super.init(frame: .zero)
  }

  @available(*, unavailable)
  required init?(coder: NSCoder) { nil }

  override var acceptsFirstResponder: Bool { true }

  var holdsKeys: Bool { window?.firstResponder === self }

  override func viewDidMoveToWindow() {
    super.viewDidMoveToWindow()

    if map.open { claim() }
  }

  override func viewWillMove(toWindow next: NSWindow?) {
    super.viewWillMove(toWindow: next)

    if next == nil { giveBack() }
  }

  func claim() {
    guard let window, window.firstResponder !== self else { return }

    saved = (window.firstResponder as? PaneMapKeyView)?.saved ?? SavedFocus(in: window)
    map.keys = self
    window.makeFirstResponder(self)
  }

  func giveBack() {
    guard let window, window.firstResponder === self else { return }

    if saved?.restore(in: window) == true { return }

    map.returnKeys()

    if window.firstResponder === self { window.makeFirstResponder(nil) }
  }

  override func keyDown(with event: NSEvent) {
    guard map.open else {
      super.keyDown(with: event)
      return
    }

    if let chord = KeyChord(event) { map.press(chord) }
  }

  // oxlint-disable-next-line visor/comments -- a pane closed or a workspace shown from the map gives a pane the first responder, so the map takes it back
  override func resignFirstResponder() -> Bool {
    DispatchQueue.main.async { [weak self] in
      guard let self, let window = self.window, self.map.open, window.firstResponder !== self else { return }

      window.makeFirstResponder(self)
    }

    return true
  }
}
