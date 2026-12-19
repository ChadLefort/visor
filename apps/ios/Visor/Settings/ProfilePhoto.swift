import Foundation

#if canImport(UIKit)
  import UIKit
#else
  import AppKit
#endif

enum ProfilePhoto {
  #if canImport(UIKit)
    static func square(_ data: Data) -> Data? {
      guard let image = UIImage(data: data) else { return nil }

      let side = min(image.size.width, image.size.height)
      let target = CGSize(width: 256, height: 256)
      let scale = target.width / side
      let format = UIGraphicsImageRendererFormat()

      format.scale = 1

      let squared = UIGraphicsImageRenderer(size: target, format: format).image { _ in
        image.draw(
          in: CGRect(
            x: (target.width - image.size.width * scale) / 2, y: (target.height - image.size.height * scale) / 2,
            width: image.size.width * scale, height: image.size.height * scale))
      }

      return squared.jpegData(compressionQuality: 0.9)
    }
  #else
    static func square(_ data: Data) -> Data? {
      guard let image = NSImage(data: data), image.size.width > 0, image.size.height > 0,
        let bitmap = NSBitmapImageRep(
          bitmapDataPlanes: nil, pixelsWide: 256, pixelsHigh: 256, bitsPerSample: 8, samplesPerPixel: 4,
          hasAlpha: true, isPlanar: false, colorSpaceName: .deviceRGB, bytesPerRow: 0, bitsPerPixel: 0)
      else { return nil }

      let side = min(image.size.width, image.size.height)
      let target = CGSize(width: 256, height: 256)
      let scale = target.width / side

      NSGraphicsContext.saveGraphicsState()
      NSGraphicsContext.current = NSGraphicsContext(bitmapImageRep: bitmap)
      image.draw(
        in: CGRect(
          x: (target.width - image.size.width * scale) / 2, y: (target.height - image.size.height * scale) / 2,
          width: image.size.width * scale, height: image.size.height * scale))
      NSGraphicsContext.restoreGraphicsState()

      return bitmap.representation(using: .jpeg, properties: [.compressionFactor: 0.9])
    }
  #endif
}
