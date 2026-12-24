#if canImport(UIKit)
  import UIKit
#else
  import Foundation
#endif

// oxlint-disable-next-line visor/comments -- SwiftUI's colorScheme gives back what preferredColorScheme forced
/// The system's own scheme, since the app's windows wear their theme's.
enum SystemScheme {
  static var light: Bool {
    #if canImport(UIKit)
      UITraitCollection.current.userInterfaceStyle == .light
    #else
      // oxlint-disable-next-line visor/comments -- how macOS keeps its scheme
      // macOS sets it only while it's dark.
      UserDefaults.standard.string(forKey: "AppleInterfaceStyle") == nil
    #endif
  }
}
