#if DEBUG
  import AppKit

  // oxlint-disable-next-line visor/comments -- AppKit and WebKit take a queued event as they take a person's
  /// Clicks and keys as a person makes them, queued to the app so each takes AppKit's whole path: event monitors,
  /// hit testing, a List's own tracking loop and the web view's key handling.
  struct EditorInput {
    let window: NSWindow

    func click(at point: CGPoint) async {
      BenchPointer(window: window).click([point])
      try? await Task.sleep(for: .milliseconds(350))
    }

    func press(_ key: String, _ modifiers: NSEvent.ModifierFlags = []) async {
      guard let code = Self.codes[key.lowercased()] else { return }

      let typed = key == "Escape" ? "\u{1b}" : key == "Space" ? " " : key
      let shown = modifiers.contains(.shift) ? typed.uppercased() : typed

      for type in [NSEvent.EventType.keyDown, .keyUp] {
        guard
          let event = NSEvent.keyEvent(
            with: type, location: .zero, modifierFlags: modifiers, timestamp: ProcessInfo.processInfo.systemUptime,
            windowNumber: window.windowNumber, context: nil,
            characters: modifiers.contains(.control) ? Self.control(typed) : shown,
            charactersIgnoringModifiers: modifiers.contains(.control) ? typed : shown, isARepeat: false, keyCode: code)
        else { continue }

        NSApp.postEvent(event, atStart: false)
      }

      try? await Task.sleep(for: .milliseconds(120))
    }

    func type(_ text: String) async {
      for letter in text { await press(String(letter)) }
    }

    private static func control(_ key: String) -> String {
      guard let value = key.unicodeScalars.first?.value, (97...122).contains(value) else { return key }

      return String(UnicodeScalar(value - 96).map(Character.init) ?? " ")
    }

    // oxlint-disable-next-line visor/comments -- ANSI virtual key codes from HIToolbox Events.h
    private static let codes: [String: UInt16] = [
      "a": 0, "s": 1, "d": 2, "f": 3, "h": 4, "g": 5, "z": 6, "x": 7, "c": 8, "v": 9, "b": 11, "q": 12, "w": 13,
      "e": 14, "r": 15, "y": 16, "t": 17, "1": 18, "2": 19, "o": 31, "u": 32, "i": 34, "p": 35, "l": 37, "j": 38,
      "k": 40, "/": 44, "n": 45, "m": 46, "space": 49, "escape": 53,
    ]
  }
#endif
