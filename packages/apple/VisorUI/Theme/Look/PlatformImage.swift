import SwiftUI

#if canImport(UIKit)
  import UIKit

  typealias PlatformImage = UIImage
  typealias PlatformFont = UIFont
#else
  import AppKit

  typealias PlatformImage = NSImage
  typealias PlatformFont = NSFont
#endif

extension PlatformImage {
  var byteCost: Int {
    #if canImport(UIKit)
      if let cgImage { return max(1, cgImage.bytesPerRow * cgImage.height) }

      return max(1, Int(size.width * scale * size.height * scale * 4))
    #else
      return max(1, representations.map { $0.pixelsWide * $0.pixelsHigh * 4 }.max() ?? 1)
    #endif
  }
}

extension Image {
  init(platform image: PlatformImage) {
    #if canImport(UIKit)
      self.init(uiImage: image)
    #else
      self.init(nsImage: image)
    #endif
  }
}
