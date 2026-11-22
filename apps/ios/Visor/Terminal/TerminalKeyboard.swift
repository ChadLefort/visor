import Observation
import TerminalCore
import UIKit

/// The keyboard row's state: Control and Alt held for the next key, the snippets panel, dictation,
/// and whether the keyboard is up. A Rex workspace keeps one row for all its panes.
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

  /// The canvas that takes the keyboard's typing, once it's on screen.
  @ObservationIgnored weak var canvas: TerminalCanvas?

  /// The held modifiers for one key; a one-shot one lets go.
  func takeModifiers() -> TerminalModifiers {
    var modifiers: TerminalModifiers = []

    if control.on { modifiers.insert(.control) }
    if alt.on { modifiers.insert(.alt) }
    if control == .once { control = .off }
    if alt == .once { alt = .off }

    return modifiers
  }

  func show() { _ = canvas?.becomeFirstResponder() }

  func hide() { _ = canvas?.resignFirstResponder() }

  /// A key from the bar or the pad, with the held modifiers added.
  func press(_ key: TerminalKey, _ modifiers: TerminalModifiers = []) { canvas?.press(key, modifiers: modifiers) }

  /// Dictates into a terminal: what's heard is typed once it's done, without pressing Return.
  func dictate(into session: TerminalSession) {
    dictation.toggle(done: { [weak session] heard in
      if let session, !heard.isEmpty { session.send(session.terminal.paste(heard)) }
    })
  }

  /// Lets go of what's held and stops listening without typing, as when the terminal goes.
  func release() {
    control = .off
    alt = .off
    dictation.cancel()
  }
}
