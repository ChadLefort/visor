import Foundation
import ImageIO
import VisorKit

enum ProfilePhoto {
  static func square(_ data: Data) -> Data? {
    guard let source = CGImageSourceCreateWithData(data as CFData, nil),
      let properties = CGImageSourceCopyPropertiesAtIndex(source, 0, nil) as? [CFString: Any],
      let width = properties[kCGImagePropertyPixelWidth] as? Int,
      let height = properties[kCGImagePropertyPixelHeight] as? Int,
      let image = ImageAttachment.thumbnail(source, side: 256 * max(width, height) / min(width, height))
    else { return nil }

    let side = min(image.width, image.height)
    let middle = CGRect(x: (image.width - side) / 2, y: (image.height - side) / 2, width: side, height: side)

    return image.cropping(to: middle).flatMap { ImageAttachment.jpeg($0, quality: 0.9) }
  }
}
