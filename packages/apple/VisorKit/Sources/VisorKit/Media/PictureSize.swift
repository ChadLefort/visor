import Foundation
import ImageIO

extension ImageAttachment {
  // oxlint-disable-next-line visor/comments -- where PNG and JPEG keep their size
  // A PNG says its size in its first few bytes and a JPEG before its pixels, after any EXIF or
  // color profile, so most pictures need only this much of their base64 decoded.
  static let headerLength = 16_384

  static func pixelSize(base64: String) -> CGSize? {
    let text = base64.utf8

    if text.count > headerLength, let head = Data(base64Encoded: Data(text.prefix(headerLength))),
      let size = pixelSize(head, whole: false)
    {
      return size
    }

    return Data(base64Encoded: base64).flatMap { pixelSize($0, whole: true) }
  }

  private static func pixelSize(_ bytes: Data, whole: Bool) -> CGSize? {
    let source = CGImageSourceCreateIncremental(nil)

    CGImageSourceUpdateData(source, bytes as CFData, whole)

    guard
      let properties = CGImageSourceCopyPropertiesAtIndex(source, 0, nil) as? [CFString: Any],
      let width = properties[kCGImagePropertyPixelWidth] as? Int,
      let height = properties[kCGImagePropertyPixelHeight] as? Int,
      width > 0, height > 0
    else { return nil }

    // oxlint-disable-next-line visor/comments -- what EXIF orientations 5 to 8 mean
    // EXIF orientations 5 to 8 turn the picture a quarter, so it's drawn with its sides swapped.
    let turned = (5...8).contains(properties[kCGImagePropertyOrientation] as? Int ?? 1)

    return turned ? CGSize(width: height, height: width) : CGSize(width: width, height: height)
  }
}
