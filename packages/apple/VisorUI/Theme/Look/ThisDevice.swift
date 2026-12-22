import Foundation

#if canImport(UIKit)
  import UIKit
#else
  import AppKit
#endif

enum ThisDevice {
  #if canImport(UIKit)
    static let name = "iPhone"
    static let press = "Tap"
    static let formWidth = CGFloat.infinity
    static let centersForms = false
  #else
    static let name = "Mac"
    static let press = "Click"
    static let formWidth: CGFloat = 440
    static let centersForms = true
  #endif
}
