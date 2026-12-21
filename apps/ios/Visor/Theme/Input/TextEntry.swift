import SwiftUI

#if canImport(UIKit)
  import UIKit
#endif

enum KeyboardKeys {
  case numberPad, decimalPad, url, asciiCapable
}

extension View {
  func keyboardKeys(_ keys: KeyboardKeys) -> some View {
    #if canImport(UIKit)
      let type: UIKeyboardType =
        switch keys {
        case .numberPad: .numberPad
        case .decimalPad: .decimalPad
        case .url: .URL
        case .asciiCapable: .asciiCapable
        }

      return keyboardType(type)
    #else
      return self
    #endif
  }

  // oxlint-disable-next-line visor/comments -- iOS text fields capitalize by default
  /// The phone would otherwise capitalize it.
  func verbatimInput() -> some View {
    #if canImport(UIKit)
      textInputAutocapitalization(.never).autocorrectionDisabled()
    #else
      autocorrectionDisabled()
    #endif
  }

  // oxlint-disable-next-line visor/comments -- macOS text fields don't capitalize
  /// A Mac capitalizes nothing on its own.
  func capitalizesWords() -> some View {
    #if canImport(UIKit)
      textInputAutocapitalization(.words)
    #else
      self
    #endif
  }
}
