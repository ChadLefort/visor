import ImageIO
import SwiftUI
import VisorKit

#if canImport(UIKit)
  import UIKit
#else
  import AppKit
#endif

enum TranscriptPlatform {
  nonisolated static var drawingContext: CGContext? {
    #if canImport(UIKit)
      UIGraphicsGetCurrentContext()
    #else
      NSGraphicsContext.current?.cgContext
    #endif
  }

  nonisolated static func image(_ pixels: CGImage) -> PlatformImage {
    #if canImport(UIKit)
      UIImage(cgImage: pixels)
    #else
      NSImage(cgImage: pixels, size: .zero)
    #endif
  }

  nonisolated static func decoded(_ data: Data, _ source: CGImageSource) -> PlatformImage? {
    #if canImport(UIKit)
      guard let image = UIImage(data: data) else { return nil }

      return image.preparingForDisplay() ?? image
    #else
      guard let properties = CGImageSourceCopyPropertiesAtIndex(source, 0, nil) as? [CFString: Any],
        let width = properties[kCGImagePropertyPixelWidth] as? Int,
        let height = properties[kCGImagePropertyPixelHeight] as? Int,
        let pixels = ImageAttachment.thumbnail(source, side: max(width, height))
      else { return nil }

      return image(pixels)
    #endif
  }
}
