import Observation
import TerminalCore
import UIKit

/// The keyboard row's state: Control and Alt held for the next key, the snippets panel, dictation,
/// and whether the keyboard is up. A terminal's host keeps one row for every pane it shows.
@Observable
final class TerminalKeyboard {
  /// A modifier on the row: held for the next key, or locked until it's tapped again.
  enum Sticky: Equatable {
    case off, once, locked

    var on: Bool { self != .off }
  }

  var control: Sticky = .off
  var alt: Sticky = .off
  /// The snippets panel over the bottom of the screen, which takes the keyboard's place.
  var panelOpen = false
  var editingSnippets = false
  /// The composer in the bar's place, for writing to an agent with the phone's own keyboard and photos.
  var composing = false
  /// Whether the keyboard is up, so the bar rides on it or sits at the foot of the screen.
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

  /// Lets go of what's held and stops listening without typing, as when the terminal goes.
  func release() {
    control = .off
    alt = .off
    dictation.cancel()
  }
}
