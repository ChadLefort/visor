import CoreGraphics
import Foundation
import ImageIO
import Testing
import UniformTypeIdentifiers

@testable import VisorKit

// oxlint-disable-next-line visor/comments -- ImageIO reads a header before the pixels
/// A picture of noise, so it doesn't compress below the header ImageIO reads first.
func noisyPicture(width: Int, height: Int, type: UTType = .png, orientation: Int = 1) throws -> String {
  var generator = SystemRandomNumberGenerator()
  var pixels = (0..<width * height * 4).map { _ in UInt8.random(in: 0...255, using: &generator) }
  let space = try #require(CGColorSpace(name: CGColorSpace.sRGB))
  let image = try pixels.withUnsafeMutableBytes { buffer in
    try #require(
      CGContext(
        data: buffer.baseAddress, width: width, height: height, bitsPerComponent: 8, bytesPerRow: width * 4,
        space: space, bitmapInfo: CGImageAlphaInfo.noneSkipLast.rawValue)?
        .makeImage())
  }
  let data = NSMutableData()
  let destination = try #require(CGImageDestinationCreateWithData(data, type.identifier as CFString, 1, nil))

  CGImageDestinationAddImage(destination, image, [kCGImagePropertyOrientation: orientation] as CFDictionary)
  try #require(CGImageDestinationFinalize(destination))

  return (data as Data).base64EncodedString()
}

private func decoded(_ mimeType: String, _ data: String) throws -> ImageAttachment {
  try JSONDecoder().decode(ImageAttachment.self, from: JSONEncoder().encode(["mimeType": mimeType, "data": data]))
}

@Test func readsAPortraitPicturesSizeFromItsHeader() throws {
  let data = try noisyPicture(width: 120, height: 300)

  #expect(data.utf8.count > ImageAttachment.headerLength)
  #expect(try decoded("image/png", data).pixelSize == CGSize(width: 120, height: 300))
}

@Test func readsASmallPicturesSize() throws {
  #expect(try decoded("image/png", noisyPicture(width: 3, height: 5)).pixelSize == CGSize(width: 3, height: 5))
}

@Test func turnsThePixelSizeOfAPhotoTakenSideways() throws {
  let data = try noisyPicture(width: 300, height: 120, type: .jpeg, orientation: 6)

  #expect(data.utf8.count > ImageAttachment.headerLength)
  #expect(try decoded("image/jpeg", data).pixelSize == CGSize(width: 120, height: 300))
}

@Test func leavesThePixelSizeOfSomethingThatIsntAPictureUnknown() throws {
  #expect(try decoded("image/png", Data("not a picture".utf8).base64EncodedString()).pixelSize == nil)
  #expect(try decoded("image/png", "!!").pixelSize == nil)
}

@Test func comparesPicturesByWhatTheyHold() throws {
  let data = try noisyPicture(width: 40, height: 20)
  let other = try noisyPicture(width: 40, height: 20)

  #expect(try decoded("image/png", data) == decoded("image/png", data))
  #expect(Set([try decoded("image/png", data), try decoded("image/png", data)]).count == 1)
  #expect(try decoded("image/png", data) != decoded("image/png", other))
  #expect(try decoded("image/png", data) != decoded("image/jpeg", data))
}

@Test func sendsAPictureAsJustItsTypeAndData() throws {
  let data = try noisyPicture(width: 3, height: 5)
  let sent = try JSONDecoder().decode(
    [String: String].self, from: JSONEncoder().encode(ImageAttachment(mimeType: "image/png", data: data)))

  #expect(sent == ["mimeType": "image/png", "data": data])
}
