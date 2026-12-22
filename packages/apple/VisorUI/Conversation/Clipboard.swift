import Foundation

#if canImport(UIKit)
  import UIKit
#else
  import AppKit
#endif

enum Clipboard {
  static func copy(_ text: String) {
    #if canImport(UIKit)
      UIPasteboard.general.string = text
    #else
      NSPasteboard.general.clearContents()
      NSPasteboard.general.setString(text, forType: .string)
    #endif
  }

  static func copy(_ url: URL) {
    #if canImport(UIKit)
      UIPasteboard.general.url = url
    #else
      NSPasteboard.general.clearContents()
      NSPasteboard.general.writeObjects([url as NSURL])
      NSPasteboard.general.setString(url.absoluteString, forType: .string)
    #endif
  }

  static var text: String? {
    #if canImport(UIKit)
      UIPasteboard.general.string
    #else
      NSPasteboard.general.string(forType: .string)
    #endif
  }
}
