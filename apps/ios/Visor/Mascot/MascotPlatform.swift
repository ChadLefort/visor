import SwiftUI

#if canImport(UIKit)
  import UIKit
#else
  import AppKit
#endif

extension View {
  func closesOnEscape() -> some View {
    #if canImport(UIKit)
      self
    #else
      keyboardShortcut(.cancelAction)
    #endif
  }
}

extension AppModel {
  func dropFieldFocus() {
    #if canImport(UIKit)
      UIApplication.shared.sendAction(#selector(UIResponder.resignFirstResponder), to: nil, from: nil, for: nil)
    #else
      NSApp.keyWindow?.makeFirstResponder(nil)
    #endif
  }
}

extension MascotEye {
  var still: Bool {
    #if canImport(UIKit)
      UIAccessibility.isReduceMotionEnabled
    #else
      NSWorkspace.shared.accessibilityDisplayShouldReduceMotion
    #endif
  }
}

extension VoiceSession.MicrophoneOff {
  var errorDescription: String? {
    #if canImport(UIKit)
      "Visor needs the microphone. Turn it on in Settings, Visor."
    #else
      "Visor needs the microphone. Turn it on in System Settings, Privacy & Security, Microphone."
    #endif
  }

  static var settings: URL? {
    #if canImport(UIKit)
      URL(string: UIApplication.openSettingsURLString)
    #else
      URL(string: "x-apple.systempreferences:com.apple.preference.security?Privacy_Microphone")
    #endif
  }
}

extension WhisperStore {
  static var transcribesOnGPU: Bool {
    // oxlint-disable-next-line visor/comments -- iOS refuses GPU work from background apps
    // Ask Visor's island transcribes in the background, where iOS refuses GPU work.
    #if canImport(UIKit)
      UIApplication.shared.applicationState != .background
    #else
      true
    #endif
  }
}
