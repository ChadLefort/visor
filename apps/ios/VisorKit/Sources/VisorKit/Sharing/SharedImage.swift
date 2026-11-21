import Foundation
import ImageIO
import UniformTypeIdentifiers

extension ImageAttachment {
  /// The longest side a shared picture keeps. A screenshot stays legible, and a camera photo shrinks
  /// to a size the agent reads as well.
  public static let sharedSide = 2048

  /// A picture as a JPEG the server takes, read from its file without decoding it whole: ImageIO
  /// draws it no larger than `side` on its longest edge, so a share extension's small memory holds
  /// even a large photo, then the quality steps down, as the app's composer does, until its base64
  /// fits the server's limit.
  public static func downscaled(
    _ source: CGImageSource, side: Int = sharedSide, limit: Int = AttachmentLimits.server.imageLength
  ) -> ImageAttachment? {
    guard let image = thumbnail(source, side: side) else { return nil }

    var quality = 0.85

    while quality > 0.2 {
      guard let data = jpeg(image, quality: quality) else { return nil }

      // Base64 takes four characters for every three bytes.
      if (data.count + 2) / 3 * 4 <= limit {
        return ImageAttachment(mimeType: "image/jpeg", data: data.base64EncodedString())
      }

      quality -= 0.15
    }

    return nil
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
