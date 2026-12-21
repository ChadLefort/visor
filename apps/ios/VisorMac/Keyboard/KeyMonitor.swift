import AppKit
import VisorKit
import WebKit

@MainActor
final class KeyMonitor {
  static let shared = KeyMonitor()

  var commands: KeyCommands?
  private var pressed: [KeyChord] = []
  private var token: Any?

  private init() {}

  func start() {
    guard token == nil else { return }

    token = NSEvent.addLocalMonitorForEvents(matching: .keyDown) { [weak self] event in
      switch MainActor.assumeIsolated({ self?.answer(event) ?? .pass }) {
      case .pass: event
      case .take: nil
      case .press(let motion): motion.event(like: event)
      }
    }
  }

  private enum Answer {
    case pass, take
    case press(KeyMotion)
  }

  private static let groups: Set<String> = ["navigation", "leader", "scrolling"]

  private func answer(_ event: NSEvent) -> Answer {
    guard let commands, commands.keyboard.preferences.vim, takesKeys(event), let chord = KeyChord(event) else {
      reset()

      return .pass
    }

    if chord.key == "Escape", !pressed.isEmpty {
      reset()

      return .take
    }

    let presses = pressed + [chord]
    let matching = KeyMap.actions.filter { Self.groups.contains($0.group) }.flatMap { action in
      commands.keyboard.preferences.keys.sequences(action.id)
        .filter { $0.starts(with: presses) }
        .map { (action: action, sequence: $0) }
    }
    let found = PaneKeys.scoped(matching, action: \.action, sequence: \.sequence)
      .filter { commands.command($0.action.id)?.enabled == true }

    if found.contains(where: { $0.sequence.count > presses.count }) {
      pressed = presses
      commands.keyboard.leading = found.contains { $0.action.group == "leader" } ? presses : []

      return .take
    }

    reset()

    guard let match = found.first, let command = commands.command(match.action.id) else { return .pass }

    switch command.doing {
    case .run: command.run()
    case .press(let motion): return .press(motion)
    }

    return .take
  }

  private func reset() {
    pressed = []
    commands?.keyboard.leading = []
  }

  private func takesKeys(_ event: NSEvent) -> Bool {
    guard
      let window = event.window, window.isMainWindow, window.attachedSheet == nil,
      !event.modifierFlags.contains(.command), commands?.app.paletteOpen == false,
      commands?.keyboard.guideOpen == false, !PaneMap.shared.open
    else { return false }

    return !typing(window.firstResponder)
  }

  private func typing(_ responder: NSResponder?) -> Bool {
    guard let view = responder as? NSView else { return false }

    if view is NSText || view is any NSTextInputClient || (view as? NSTextField)?.isEditable == true { return true }

    var ancestor: NSView? = view

    while let next = ancestor {
      if next is WKWebView { return true }

      ancestor = next.superview
    }

    return false
  }
}

extension KeyChord {
  private static let named: [Int: String] = [
    Int(NSUpArrowFunctionKey): "ArrowUp", Int(NSDownArrowFunctionKey): "ArrowDown",
    Int(NSLeftArrowFunctionKey): "ArrowLeft", Int(NSRightArrowFunctionKey): "ArrowRight", 0x0D: "Enter",
    0x1B: "Escape", 0x09: "Tab", 0x7F: "Backspace", Int(NSDeleteFunctionKey): "Delete",
    Int(NSHomeFunctionKey): "Home", Int(NSEndFunctionKey): "End", Int(NSPageUpFunctionKey): "PageUp",
    Int(NSPageDownFunctionKey): "PageDown",
  ]

  // oxlint-disable-next-line visor/comments -- matches the DOM KeyboardEvent.key format
  /// A press as the shared keys write it: a held letter lowercase with Shift spelled out, a plain one carrying
  /// Shift in its case, as `event.key` does on the web.
  init?(_ event: NSEvent) {
    guard let typed = event.charactersIgnoringModifiers, let scalar = typed.unicodeScalars.first else { return nil }

    let flags = event.modifierFlags
    let held = flags.contains(.command) || flags.contains(.control) || flags.contains(.option)
    let key = Self.named[Int(scalar.value)] ?? (held ? typed.lowercased() : typed)

    self.init(
      mod: flags.contains(.command), ctrl: flags.contains(.control), alt: flags.contains(.option),
      shift: flags.contains(.shift) && (held || key.count > 1), key: key)
  }
}

extension KeyMotion {
  nonisolated private var key: (code: UInt16, character: Int) {
    switch self {
    case .down: (125, NSDownArrowFunctionKey)
    case .up: (126, NSUpArrowFunctionKey)
    case .left: (123, NSLeftArrowFunctionKey)
    case .right: (124, NSRightArrowFunctionKey)
    case .first: (115, NSHomeFunctionKey)
    case .last: (119, NSEndFunctionKey)
    case .pageDown: (121, NSPageDownFunctionKey)
    case .pageUp: (116, NSPageUpFunctionKey)
    }
  }

  nonisolated func event(like press: NSEvent) -> NSEvent? {
    let typed = UnicodeScalar(UInt16(key.character)).map { String(Character($0)) } ?? ""

    return NSEvent.keyEvent(
      with: .keyDown, location: press.locationInWindow, modifierFlags: [.function, .numericPad],
      timestamp: press.timestamp, windowNumber: press.windowNumber, context: nil, characters: typed,
      charactersIgnoringModifiers: typed, isARepeat: press.isARepeat, keyCode: key.code)
  }
}
