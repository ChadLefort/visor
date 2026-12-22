import Foundation

#if canImport(UIKit)
  import UIKit
#else
  import AppKit
#endif

enum SystemLinks {
  static func open(_ url: URL) async {
    #if canImport(UIKit)
      await UIApplication.shared.open(url)
    #else
      NSWorkspace.shared.open(url)
    #endif
  }
}
