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
      let typed = key == "Escape" ? "\u{1b}" : key == "Space" ? " " : key

      guard let code = typed.lowercased().first.flatMap({ BenchScript.keyCodes[$0] }) else { return }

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
  }
#endif
