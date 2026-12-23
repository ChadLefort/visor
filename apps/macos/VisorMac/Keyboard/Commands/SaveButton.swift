import AppKit
import SwiftUI
import VisorKit

// oxlint-disable-next-line visor/comments -- SwiftUI's keyboardShortcut(.return) ignores a held Shift
/// Sends or saves what a field holds, also with the key for it. SwiftUI's own shortcut takes ⇧⌘↩ for ⌘↩, and the
/// button would get it before the menu's Maximize Pane.
struct SaveButton: View {
  let title: String
  var symbol: String?
  let action: () -> Void
  @Environment(\.isEnabled) private var enabled

  init(_ title: String, systemImage: String? = nil, action: @escaping () -> Void) {
    self.title = title
    symbol = systemImage
    self.action = action
  }

  var body: some View {
    Button(action: action) {
      if let symbol { Label(title, systemImage: symbol) } else { Text(title) }
    }
    .background { SaveKey(enabled: enabled, action: action) }
  }
}

private struct SaveKey: NSViewRepresentable {
  let enabled: Bool
  let action: () -> Void

  func makeNSView(context: Context) -> SaveKeyView { SaveKeyView() }

  func updateNSView(_ view: SaveKeyView, context: Context) {
    view.enabled = enabled
    view.action = action
  }
}

private final class SaveKeyView: NSView {
  var enabled = false
  var action: () -> Void = {}

  override func hitTest(_ point: NSPoint) -> NSView? { nil }

  override func performKeyEquivalent(with event: NSEvent) -> Bool {
    guard enabled, let chord = KeyChord(event), Keyboard.shared.preferences.keys.saves(on: chord) else { return false }

    action()

    return true
  }
}
