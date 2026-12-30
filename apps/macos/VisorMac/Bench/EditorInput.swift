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

      guard let letter = typed.first, BenchScript.keyCodes[Character(letter.lowercased())] != nil else { return }

      for type in [NSEvent.EventType.keyDown, .keyUp] {
        if let event = window.key(letter, type, modifiers) { NSApp.postEvent(event, atStart: false) }
      }

      try? await Task.sleep(for: .milliseconds(120))
    }

    func type(_ text: String) async {
      for letter in text { await press(String(letter)) }
    }
  }
#endif
