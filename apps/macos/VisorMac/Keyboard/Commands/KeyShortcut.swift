import SwiftUI
import VisorKit

extension KeyChord {
  private static let named: [String: KeyEquivalent] = [
    "Enter": .return, "Escape": .escape, "Tab": .tab, "Backspace": .delete, "Delete": .deleteForward,
    "ArrowUp": .upArrow, "ArrowDown": .downArrow, "ArrowLeft": .leftArrow, "ArrowRight": .rightArrow, "Home": .home,
    "End": .end, "PageUp": .pageUp, "PageDown": .pageDown, " ": .space,
  ]

  // oxlint-disable-next-line visor/comments -- AppKit menu items take only single-press shortcuts
  /// The menu shortcut for a single press held with ⌘ or Ctrl, plus backtick for pane mode.
  var shortcut: KeyboardShortcut? {
    guard mod || ctrl || (!held && !shift && key == "`"),
      let key = Self.named[key] ?? key.first.map({ KeyEquivalent($0) })
    else { return nil }

    let modifiers: EventModifiers = [
      mod ? .command : [], ctrl ? .control : [], alt ? .option : [], shift ? .shift : [],
    ]

    return KeyboardShortcut(key, modifiers: modifiers)
  }
}

extension View {
  func shortcut(_ action: String?, in keys: KeyMap) -> some View {
    keyboardShortcut(
      action.flatMap { keys.sequences($0).lazy.compactMap { $0.count == 1 ? $0[0].shortcut : nil }.first })
  }
}
