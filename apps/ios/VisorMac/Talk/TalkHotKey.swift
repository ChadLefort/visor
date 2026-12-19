import Carbon.HIToolbox
import SwiftUI

// oxlint-disable-next-line visor/comments -- Carbon hot keys need no Accessibility permission
/// Carbon's hot keys need no Accessibility permission, which a global key monitor would.
enum TalkHotKey {
  private(set) static var label: String?
  private(set) static var shortcut: KeyboardShortcut?
  static let keys = ["⌥", "Space"]

  private static var registered = false
  private static var escape: EventHotKeyRef?
  private static var open: EventHotKeyRef?
  private static let talkID: UInt32 = 1
  private static let escapeID: UInt32 = 2
  private static let openID: UInt32 = 3
  private static let signature = OSType(0x5649_5352)

  static func register() {
    var pressed = EventTypeSpec(eventClass: OSType(kEventClassKeyboard), eventKind: UInt32(kEventHotKeyPressed))
    let installed = InstallEventHandler(
      GetApplicationEventTarget(),
      { _, event, _ in
        var key = EventHotKeyID()
        let read = GetEventParameter(
          event, EventParamName(kEventParamDirectObject), EventParamType(typeEventHotKeyID), nil,
          MemoryLayout<EventHotKeyID>.size, nil, &key)

        guard read == noErr else { return read }

        // oxlint-disable-next-line visor/comments -- Carbon delivers hot keys on the main run loop
        // Carbon delivers hot keys on the main run loop.
        MainActor.assumeIsolated { TalkHotKey.pressed(key.id) }

        return noErr
      }, 1, &pressed, nil, nil)

    guard installed == noErr else { return }

    var hotKey: EventHotKeyRef?
    let id = EventHotKeyID(signature: signature, id: talkID)

    guard
      RegisterEventHotKey(UInt32(kVK_Space), UInt32(optionKey), id, GetApplicationEventTarget(), 0, &hotKey) == noErr
    else { return }

    registered = true
    label = keys.joined()
    shortcut = KeyboardShortcut(.space, modifiers: .option)
  }

  static func takeEscape(_ take: Bool) {
    if take, escape == nil, registered {
      let id = EventHotKeyID(signature: signature, id: escapeID)

      RegisterEventHotKey(UInt32(kVK_Escape), 0, id, GetApplicationEventTarget(), 0, &escape)
    } else if !take, let held = escape {
      UnregisterEventHotKey(held)
      escape = nil
    }
  }

  static func takeOpen(_ take: Bool) {
    if take, open == nil, registered {
      let id = EventHotKeyID(signature: signature, id: openID)

      RegisterEventHotKey(UInt32(kVK_Return), UInt32(cmdKey), id, GetApplicationEventTarget(), 0, &open)
    } else if !take, let held = open {
      UnregisterEventHotKey(held)
      open = nil
    }
  }

  private static func pressed(_ id: UInt32) {
    switch id {
    case escapeID: AppModel.shared.closeMascot()
    case openID: AppModel.shared.openVoiceChat()
    default: AppModel.shared.summonMascot()
    }
  }

  #if DEBUG
    // oxlint-disable-next-line visor/comments -- screenshot capture runs leave the global hot key unregistered
    /// Screenshot runs leave ⌥Space to the owner's own Visor, so nothing registers it; this shows its label anyway,
    /// so captures draw the key hints.
    static func labelForCapture() {
      label = keys.joined()
      shortcut = KeyboardShortcut(.space, modifiers: .option)
    }
  #endif
}
