import CoreGraphics
import Testing

@testable import TerminalCore

private func rects(_ text: String) -> [CGRect]? { BlockElement.parts(of: text)?.map(\.rect) }

@Test func blockElementsFillTheirShareOfTheCell() {
  #expect(rects("█") == [CGRect(x: 0, y: 0, width: 1, height: 1)])
  #expect(rects("▀") == [CGRect(x: 0, y: 0, width: 1, height: 0.5)])
  #expect(rects("▂") == [CGRect(x: 0, y: 0.75, width: 1, height: 0.25)])
  #expect(rects("▐") == [CGRect(x: 0.5, y: 0, width: 0.5, height: 1)])
  #expect(rects("▏") == [CGRect(x: 0, y: 0, width: 0.125, height: 1)])
  #expect(BlockElement.parts(of: "▒")?.map(\.opacity) == [0.5])
}

// Claude Code's logo is drawn in these: `▐▛███▜▌`, `▝▜█████▛▘`, `▘▘ ▝▝`.
@Test func quadrantsFillTheQuartersTheyName() {
  let topLeft = CGRect(x: 0, y: 0, width: 0.5, height: 0.5)
  let topRight = CGRect(x: 0.5, y: 0, width: 0.5, height: 0.5)
  let bottomLeft = CGRect(x: 0, y: 0.5, width: 0.5, height: 0.5)
  let bottomRight = CGRect(x: 0.5, y: 0.5, width: 0.5, height: 0.5)

  #expect(rects("▘") == [topLeft])
  #expect(rects("▝") == [topRight])
  #expect(rects("▛") == [topLeft, topRight, bottomLeft])
  #expect(rects("▜") == [topLeft, topRight, bottomRight])
  #expect(rects("▚") == [topLeft, bottomRight])
  #expect(rects("▟") == [topRight, bottomLeft, bottomRight])
}

// A phone's cells are fractions of a point wide, so an edge that isn't snapped lands mid-pixel and the
// pixel it shares with the next cell is only partly covered by each.
@Test func blocksSideBySideLeaveNoSeam() throws {
  let context = try #require(
    CGContext(
      data: nil, width: 60, height: 60, bitsPerComponent: 8, bytesPerRow: 0, space: CGColorSpaceCreateDeviceRGB(),
      bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue))
  let full = try #require(BlockElement.parts(of: "█"))
  let cell = CGSize(width: 9.61, height: 19.3)

  context.scaleBy(x: 3, y: 3)

  for column in 0..<2 {
    for row in 0..<2 {
      context.fill(
        full, in: CGRect(origin: CGPoint(x: CGFloat(column) * cell.width, y: CGFloat(row) * cell.height), size: cell),
        color: CGColor(red: 1, green: 1, blue: 1, alpha: 1))
    }
  }

  let pixels = try #require(context.data).assumingMemoryBound(to: UInt8.self)
  let covered = (0..<60).flatMap { y in (0..<57).map { x in pixels[y * context.bytesPerRow + x * 4 + 3] } }

  #expect(covered.allSatisfy { $0 == 255 })
}

@Test func otherTextIsNoBlock() {
  #expect(BlockElement.parts(of: "a") == nil)
  #expect(BlockElement.parts(of: "─") == nil)
  #expect(BlockElement.parts(of: "██") == nil)
}
