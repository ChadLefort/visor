import SwiftUI

#if os(iOS)
  // oxlint-disable-next-line visor/comments -- the Mac's hover hint lives in VisorMac/Hints; a phone has no hover
  /// Shared views name icon-only controls with `.hint`; on the phone it is only the accessibility label.
  extension View {
    func hint(_ label: String) -> some View {
      accessibilityLabel(label)
    }
  }
#endif
