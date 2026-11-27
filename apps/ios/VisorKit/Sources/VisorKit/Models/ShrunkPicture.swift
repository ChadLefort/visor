import Foundation
import ImageIO
import UniformTypeIdentifiers

extension ImageAttachment {
  /// The longest side a picture sent with a message keeps. A screenshot stays legible, and a camera
  /// photo shrinks to a size the agent reads as well.
  public static let longestSide = 2048

  /// A picture as a JPEG the server takes, read without decoding it whole: ImageIO draws it no larger
  /// than `longestSide` on its longest edge, so a share extension's small memory holds even a large
  /// photo, then the quality steps down until its base64 fits the server's limit.
  public static func shrunk(_ source: CGImageSource) -> ImageAttachment? {
    thumbnail(source, side: longestSide).flatMap(encoded)
  }

  /// A drawn picture as a JPEG whose base64 fits the server's limit, the quality stepping down until it does.
  static func encoded(_ image: CGImage) -> ImageAttachment? {
    let limit = AttachmentLimits.server.imageLength

    var quality = 0.85

    while quality > 0.2 {
      guard let data = jpeg(image, quality: quality) else { return nil }

      if (data.count + 2) / 3 * 4 <= limit {
        return ImageAttachment(mimeType: "image/jpeg", data: data.base64EncodedString())
      }

      quality -= 0.15
    }

    return nil
  }

  /// A picture's encoded bytes, like a photo the library hands over, shrunk the same way.
  public static func shrunk(_ data: Data) -> ImageAttachment? {
    CGImageSourceCreateWithData(data as CFData, nil).flatMap(shrunk)
  }

  /// A picture no larger than `side` on its longest edge, turned the way its camera held it.
  public static func thumbnail(_ source: CGImageSource, side: Int) -> CGImage? {
    CGImageSourceCreateThumbnailAtIndex(
      source, 0,
      [
        kCGImageSourceCreateThumbnailFromImageAlways: true,
        kCGImageSourceCreateThumbnailWithTransform: true,
        kCGImageSourceThumbnailMaxPixelSize: side,
        kCGImageSourceShouldCacheImmediately: true,
      ] as CFDictionary)
  }

  private static func jpeg(_ image: CGImage, quality: Double) -> Data? {
    let data = NSMutableData()

    guard let destination = CGImageDestinationCreateWithData(data, UTType.jpeg.identifier as CFString, 1, nil) else {
      return nil
    }

    CGImageDestinationAddImage(
      destination, image, [kCGImageDestinationLossyCompressionQuality: quality] as CFDictionary)

    return CGImageDestinationFinalize(destination) ? data as Data : nil
  }
}
