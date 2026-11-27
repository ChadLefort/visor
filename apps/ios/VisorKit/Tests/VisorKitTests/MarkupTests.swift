import CoreGraphics
import Foundation
import Testing

@testable import VisorKit

private let size = CGSize(width: 400, height: 200)

private func context(width: Int, height: Int, data: UnsafeMutableRawPointer? = nil) throws -> CGContext {
  let space = try #require(CGColorSpace(name: CGColorSpace.sRGB))

  return try #require(
    CGContext(
      data: data, width: width, height: height, bitsPerComponent: 8, bytesPerRow: width * 4,
      space: space, bitmapInfo: CGImageAlphaInfo.noneSkipLast.rawValue))
}

// A plain white picture, as a photo the composer attached.
private func blank() throws -> ImageAttachment {
  let white = try context(width: Int(size.width), height: Int(size.height))

  white.setFillColor(CGColor(srgbRed: 1, green: 1, blue: 1, alpha: 1))
  white.fill(CGRect(origin: .zero, size: size))

  let image = try #require(white.makeImage())

  return try #require(ImageAttachment.encoded(image))
}

/// Where the sent picture is red, by pixel measured from its top left as marks are.
private func redPixels(_ attachment: ImageAttachment) throws -> Set<[Int]> {
  let image = try #require(attachment.picture())
  var pixels = [UInt8](repeating: 0, count: image.width * image.height * 4)

  try pixels.withUnsafeMutableBytes { buffer in
    try context(width: image.width, height: image.height, data: buffer.baseAddress)
      .draw(image, in: CGRect(x: 0, y: 0, width: image.width, height: image.height))
  }

  var red = Set<[Int]>()

  for y in 0..<image.height {
    for x in 0..<image.width {
      let at = (y * image.width + x) * 4

      if pixels[at] > 200, pixels[at + 1] < 120, pixels[at + 2] < 120 { red.insert([x, y]) }
    }
  }

  return red
}

@Test func aDragMakesTheMarkItsToolDraws() {
  let drag = [CGPoint(x: 50, y: 40), CGPoint(x: 80, y: 60), CGPoint(x: 10, y: 90)]

  #expect(MarkupShape.dragged(.arrow, along: drag, minimum: 5) == .arrow(from: drag[0], to: drag[2]))
  #expect(
    MarkupShape.dragged(.rectangle, along: drag, minimum: 5) == .rectangle(CGRect(x: 10, y: 40, width: 40, height: 50)))
  #expect(
    MarkupShape.dragged(.ellipse, along: drag, minimum: 5) == .ellipse(CGRect(x: 10, y: 40, width: 40, height: 50)))
  #expect(MarkupShape.dragged(.pen, along: drag, minimum: 5) == .pen(drag))
  #expect(MarkupShape.dragged(.label, along: drag, minimum: 5) == nil)
}

@Test func aTapIsNoShapeButAPenStrokeThatComesBackIsKept() {
  let tap = [CGPoint(x: 50, y: 40), CGPoint(x: 51, y: 41)]
  let loop = [CGPoint(x: 50, y: 40), CGPoint(x: 90, y: 40), CGPoint(x: 52, y: 41)]

  for tool in [MarkupTool.arrow, .rectangle, .ellipse] {
    #expect(MarkupShape.dragged(tool, along: tap, minimum: 5) == nil)
  }

  #expect(MarkupShape.dragged(.pen, along: loop, minimum: 5) == .pen(loop))
  #expect(MarkupShape.dragged(.pen, along: [tap[0]], minimum: 5) == nil)
}

@Test func marksAreDrawnInRedWhereTheyWereMadeAndNowhereElse() throws {
  let marked = try #require(
    try blank().markedUp([
      .rectangle(CGRect(x: 20, y: 20, width: 100, height: 60)),
      .arrow(from: CGPoint(x: 200, y: 150), to: CGPoint(x: 350, y: 150)),
    ]))
  let red = try redPixels(marked)

  #expect(red.contains([20, 50]))
  #expect(red.contains([70, 80]))
  #expect(!red.contains([70, 50]))
  #expect(red.contains([280, 150]))
  // The head spreads back from the tip on both sides.
  #expect(red.contains([340, 146]))
  #expect(red.contains([340, 154]))
  #expect(!red.contains([280, 30]))
}

@Test func aLabelIsWrittenUprightCenteredAndInsideTheEdges() throws {
  let marked = try #require(try blank().markedUp([.label("T", at: CGPoint(x: 200, y: 100))]))
  let centered = try redPixels(marked)
  let rows = Dictionary(grouping: centered, by: { $0[1] })
  let top = try #require(rows.keys.min())
  let bottom = try #require(rows.keys.max())
  let left = try #require(centered.map { $0[0] }.min())
  let right = try #require(centered.map { $0[0] }.max())
  let topCount = try #require(rows[top]?.count)
  let bottomCount = try #require(rows[bottom]?.count)

  #expect(left < 200 && right > 200)
  #expect(top < 100 && bottom > 100)
  // A T's bar is at its top, so upright it's widest there.
  #expect(topCount > bottomCount)

  // A label placed right on the corner stays inside the picture instead of clipping off.
  let edged = try #require(try blank().markedUp([.label("EDGE", at: CGPoint(x: 398, y: 2))]))
  let corner = try redPixels(edged)

  #expect(!corner.isEmpty)
  #expect(corner.allSatisfy { $0[0] < Int(size.width) - 2 && $0[1] >= 2 })
}

@Test func aMarkedPictureKeepsItsSize() throws {
  let marked = try #require(try blank().markedUp([.ellipse(CGRect(x: 10, y: 10, width: 50, height: 50))]))
  let image = try #require(marked.picture())

  #expect(image.width == Int(size.width))
  #expect(image.height == Int(size.height))
  #expect(marked.mimeType == "image/jpeg")
}
