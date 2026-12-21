import AppKit
import Carbon.HIToolbox

enum MacKeysym {
  private static let specialKeys: [UInt16: UInt32] = [
    UInt16(kVK_Return): 0xFF0D,
    UInt16(kVK_Tab): 0xFF09,
    UInt16(kVK_Delete): 0xFF08,
    UInt16(kVK_ForwardDelete): 0xFFFF,
    UInt16(kVK_Escape): 0xFF1B,
    UInt16(kVK_LeftArrow): 0xFF51,
    UInt16(kVK_UpArrow): 0xFF52,
    UInt16(kVK_RightArrow): 0xFF53,
    UInt16(kVK_DownArrow): 0xFF54,
    UInt16(kVK_Home): 0xFF50,
    UInt16(kVK_End): 0xFF57,
    UInt16(kVK_PageUp): 0xFF55,
    UInt16(kVK_PageDown): 0xFF56,
    UInt16(kVK_F1): 0xFFBE,
    UInt16(kVK_F2): 0xFFBF,
    UInt16(kVK_F3): 0xFFC0,
    UInt16(kVK_F4): 0xFFC1,
    UInt16(kVK_F5): 0xFFC2,
    UInt16(kVK_F6): 0xFFC3,
    UInt16(kVK_F7): 0xFFC4,
    UInt16(kVK_F8): 0xFFC5,
    UInt16(kVK_F9): 0xFFC6,
    UInt16(kVK_F10): 0xFFC7,
    UInt16(kVK_F11): 0xFFC8,
    UInt16(kVK_F12): 0xFFC9,
    UInt16(kVK_ANSI_KeypadEnter): 0xFF8D,
  ]

  private static let modifierKeys: [(flag: NSEvent.ModifierFlags, keyCode: UInt16, keysym: UInt32)] = [
    (.shift, UInt16(kVK_Shift), 0xFFE1),
    (.shift, UInt16(kVK_RightShift), 0xFFE2),
    (.control, UInt16(kVK_Control), 0xFFE3),
    (.control, UInt16(kVK_RightControl), 0xFFE4),
    (.option, UInt16(kVK_Option), 0xFFE9),
    (.option, UInt16(kVK_RightOption), 0xFFEA),
    (.command, UInt16(kVK_Command), 0xFFEB),
    (.command, UInt16(kVK_RightCommand), 0xFFEC),
    (.capsLock, UInt16(kVK_CapsLock), 0xFFE5),
  ]

  static func keysym(for event: NSEvent) -> UInt32? {
    if let mapped = specialKeys[event.keyCode] {
      return mapped
    }

    let useUnmodified =
      event.modifierFlags.contains(.control) || event.modifierFlags.contains(.command)
    let text = useUnmodified ? event.charactersIgnoringModifiers : event.characters

    guard let scalar = text?.unicodeScalars.first else { return nil }

    return keysym(for: scalar)
  }

  static func keysym(for scalar: UnicodeScalar) -> UInt32? {
    let value = scalar.value

    if (0x0020...0x007E).contains(value) || (0x00A0...0x00FF).contains(value) {
      return value
    }

    if value > 0x00FF {
      return 0x0100_0000 | value
    }

    return nil
  }

  static func modifierTransition(
    for event: NSEvent, previous: NSEvent.ModifierFlags
  ) -> (keysym: UInt32, down: Bool)? {
    let keyCode = event.keyCode
    let current = event.modifierFlags

    if let match = modifierKeys.first(where: { $0.keyCode == keyCode }) {
      let down = current.contains(match.flag)
      return (match.keysym, down)
    }

    for entry in modifierKeys {
      let wasDown = previous.contains(entry.flag)
      let isDown = current.contains(entry.flag)

      if wasDown != isDown {
        return (entry.keysym, isDown)
      }
    }

    return nil
  }
}
