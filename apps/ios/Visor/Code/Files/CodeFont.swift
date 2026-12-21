import SwiftUI

#if canImport(UIKit)
  import UIKit
#else
  import AppKit
#endif

enum CodeFont {
  static func scaled(_ size: CGFloat) -> PlatformFont {
    let face = PlatformFont(name: Fonts.monoFace, size: size) ?? .monospacedSystemFont(ofSize: size, weight: .regular)

    #if canImport(UIKit)
      return UIFontMetrics(forTextStyle: .body).scaledFont(for: face)
    #else
      return face
    #endif
  }
}
