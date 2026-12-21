import AppKit
import SwiftUI
import VisorKit

// oxlint-disable-next-line visor/comments -- SwiftUI focus doesn't take first responder from AppKit views
/// The map's keys. A pane's page can be an AppKit view holding the keys (a terminal, an editor, a web page), which
/// SwiftUI's focus doesn't take them from, so the map has a view of its own that does, and gives them back.
struct PaneMapKeys: NSViewRepresentable {
  let map: PaneMap

  func makeNSView(context: Context) -> PaneMapKeyView { PaneMapKeyView(map: map) }

  func updateNSView(_ view: PaneMapKeyView, context: Context) {
    if map.open { view.claim() }
  }
}

final class PaneMapKeyView: NSView {
  private let map: PaneMap
  private weak var previous: NSResponder?
  private var selection: NSRange?

  init(map: PaneMap) {
    self.map = map
    super.init(frame: .zero)
  }

  @available(*, unavailable)
  required init?(coder: NSCoder) { nil }

  override var acceptsFirstResponder: Bool { true }

  var holdsKeys: Bool { window?.firstResponder === self }

  override func hitTest(_ point: NSPoint) -> NSView? { nil }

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

    let holder = window.firstResponder

    previous = (holder as? PaneMapKeyView)?.previous ?? Self.owner(of: holder)
    selection = (holder as? NSTextView)?.selectedRange()
    map.keys = self
    window.makeFirstResponder(self)
  }

  func giveBack() {
    guard let window, window.firstResponder === self else { return }

    if let view = previous as? NSView, view.window === window, window.makeFirstResponder(view) {
      // oxlint-disable-next-line visor/comments -- AppKit selects a text field's whole text when it takes focus
      // AppKit selects all of a text field's text when it becomes first responder, which the next key would replace.
      if let selection, let editor = window.firstResponder as? NSTextView { editor.setSelectedRange(selection) }

      return
    }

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

  // oxlint-disable-next-line visor/comments -- AppKit hands the first responder to whatever asks for it
  /// A pane closed or a workspace shown from the map gives the keys to a pane, and the map takes them back.
  override func resignFirstResponder() -> Bool {
    DispatchQueue.main.async { [weak self] in
      guard let self, let window = self.window, self.map.open, window.firstResponder !== self else { return }

      window.makeFirstResponder(self)
    }

    return true
  }

  // oxlint-disable-next-line visor/comments -- AppKit's shared field editor
  /// A text field edits through the window's shared field editor, which leaves the window once focus moves on, so
  /// the field itself is what gets the keys back.
  private static func owner(of responder: NSResponder?) -> NSResponder? {
    guard let editor = responder as? NSTextView, editor.isFieldEditor else { return responder }

    return editor.delegate as? NSResponder ?? responder
  }
}
