import Foundation

#if canImport(UIKit)
  import UIKit
#endif

enum LowMemory {
  // oxlint-disable-next-line visor/comments -- NSCache on macOS evicts under memory pressure
  /// A Mac's NSCache gives memory back on its own.
  static func clears(_ clear: @escaping @MainActor () -> Void) {
    #if canImport(UIKit)
      NotificationCenter.default.addObserver(
        forName: UIApplication.didReceiveMemoryWarningNotification, object: nil, queue: .main
      ) { _ in
        MainActor.assumeIsolated { clear() }
      }
    #endif
  }
}
