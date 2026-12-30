#if DEBUG
  import AppKit

  // oxlint-disable-next-line visor/comments -- ANSI virtual key codes, which key handlers read alongside the characters
  /// Key presses posted to the bench's window as the keyboard would send them, with the ANSI key code each key
  /// handler reads beside the characters.
  extension BenchScript {
    static let keyCodes: [Character: UInt16] = [
      "a": 0, "s": 1, "d": 2, "f": 3, "h": 4, "g": 5, "z": 6, "x": 7, "c": 8, "v": 9, "b": 11, "q": 12, "w": 13,
      "e": 14, "r": 15, "y": 16, "t": 17, "1": 18, "2": 19, "o": 31, "u": 32, "i": 34, "p": 35, "l": 37, "j": 38,
      "k": 40, "/": 44, "n": 45, "m": 46, " ": 49, "\u{1b}": 53, "\u{f701}": 125,
    ]

    func press(_ text: some StringProtocol) async throws -> BenchSample {
      guard let field = window.firstResponder as? NSTextView else {
        throw BenchFailure(
          "No text view has the keys; the first responder is \(window.firstResponder.map { "\(Swift.type(of: $0))" } ?? "none")."
        )
      }

      var left = text[...]
      var sent: CFTimeInterval?
      var walls: [Double] = []
      let typed = field.string
      let meter = BenchMeter()
      let frames = await frames.record { _ in
        if let at = sent {
          walls.append((CACurrentMediaTime() - at) * 1000)
          sent = nil

          return !left.isEmpty
        }

        let key = left.removeFirst()

        sent = CACurrentMediaTime()
        self.send(key, .keyDown)
        self.send(key, .keyUp)

        return true
      }
      let sample = meter.stop(frames: frames, walls: walls)

      guard field.string == typed + text else { throw BenchFailure("The keys didn't all land in the text view.") }

      return sample
    }

    // oxlint-disable-next-line visor/comments -- NSEvent reads the rate from the keyboard driver, which no launch argument reaches
    /// Every machine's held keys scroll at one rate, as fast a key repeat as System Settings offers, whatever its own is.
    private static let fixedRepeat: Void = {
      let fixed: @convention(block) (AnyObject) -> TimeInterval = { _ in keyRepeat }

      class_getClassMethod(NSEvent.self, #selector(getter: NSEvent.keyRepeatInterval)).map {
        _ = method_setImplementation($0, imp_implementationWithBlock(fixed))
      }
    }()

    static let keyRepeat = 1.0 / 30

    func hold(_ key: Character, control: Bool = false, for seconds: Double) async throws -> BenchSample {
      _ = Self.fixedRepeat

      guard NSEvent.keyRepeatInterval == Self.keyRepeat else { throw BenchFailure("The key repeat rate isn't fixed.") }

      var next = 0.0

      let sample = await frames.sample { elapsed in
        guard elapsed < seconds else { return false }

        if elapsed >= next {
          self.send(key, .keyDown, control: control, repeating: next > 0)
          next += Self.keyRepeat
        }

        return true
      }

      send(key, .keyUp, control: control)

      return sample
    }

    func send(
      _ key: Character, _ type: NSEvent.EventType, control: Bool = false, command: Bool = false, repeating: Bool = false
    ) {
      let held: NSEvent.ModifierFlags = control ? .control : command ? .command : []

      guard let event = window.key(key, type, held, repeating: repeating) else { return }

      NSApp.sendEvent(event)
    }
  }

  extension NSWindow {
    // oxlint-disable-next-line visor/comments -- AppKit's characters for control and a letter are the ASCII control codes
    func key(
      _ key: Character, _ type: NSEvent.EventType, _ held: NSEvent.ModifierFlags = [], repeating: Bool = false
    ) -> NSEvent? {
      let bare = held.contains(.shift) ? key.uppercased() : String(key)
      let code = held.contains(.control) && key.isLetter ? key.asciiValue : nil

      return NSEvent.keyEvent(
        with: type, location: .zero, modifierFlags: held, timestamp: ProcessInfo.processInfo.systemUptime,
        windowNumber: windowNumber, context: nil, characters: code.map { String(UnicodeScalar($0 & 0x1F)) } ?? bare,
        charactersIgnoringModifiers: bare, isARepeat: repeating,
        keyCode: BenchScript.keyCodes[Character(key.lowercased())] ?? 49)
    }
  }
#endif
