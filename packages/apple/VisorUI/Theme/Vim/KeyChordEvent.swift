#if os(macOS)
  import AppKit
  import VisorKit

  extension KeyChord {
    private static let named: [Int: String] = [
      Int(NSUpArrowFunctionKey): "ArrowUp", Int(NSDownArrowFunctionKey): "ArrowDown",
      Int(NSLeftArrowFunctionKey): "ArrowLeft", Int(NSRightArrowFunctionKey): "ArrowRight", 0x0D: "Enter",
      0x1B: "Escape", 0x09: "Tab", 0x7F: "Backspace", Int(NSDeleteFunctionKey): "Delete",
      Int(NSHomeFunctionKey): "Home", Int(NSEndFunctionKey): "End", Int(NSPageUpFunctionKey): "PageUp",
      Int(NSPageDownFunctionKey): "PageDown",
    ].merging((1...12).map { (Int(NSF1FunctionKey) + $0 - 1, "F\($0)") }) { name, _ in name }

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
#endif
