import Observation
import TerminalCore
import UIKit

@Observable
final class TerminalKeyboard {
  enum Sticky: Equatable {
    case off, once, locked

    var on: Bool { self != .off }
  }

  var control: Sticky = .off
  var alt: Sticky = .off
  var panelOpen = false
  var editingSnippets = false
  var composing = false
  var keyboardShown = false
  let dictation = Dictation()

  var listening: Bool { dictation.listening }

  /// The held modifiers for one key; a one-shot one lets go.
  func takeModifiers() -> TerminalModifiers {
    var modifiers: TerminalModifiers = []

    if control.on { modifiers.insert(.control) }
    if alt.on { modifiers.insert(.alt) }
    if control == .once { control = .off }
    if alt == .once { alt = .off }

    return modifiers
  }

  func release() {
    control = .off
    alt = .off
    dictation.cancel()
  }
}
