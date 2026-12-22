import CoreGraphics

/// Unicode's block elements (U+2580 to U+259F) as the parts of a cell each fills, in fractions of the
/// cell from its top left. Drawn as rectangles they meet their neighbours edge to edge, as desktop
/// terminals draw them; a font's glyphs for them stop short of the cell and can come from a fallback
/// font of another size.
public enum BlockElement {
  public struct Part: Equatable, Sendable {
    public var rect: CGRect
    public var opacity: CGFloat = 1
  }

  public static func parts(of text: String) -> [Part]? {
    guard text.unicodeScalars.count == 1, let value = text.unicodeScalars.first?.value else { return nil }

    switch value {
    case 0x2580: return [fill(0, 0, 1, 0.5)]
    case 0x2581...0x2587:
      let height = CGFloat(value - 0x2580) / 8

      return [fill(0, 1 - height, 1, height)]
    case 0x2588: return [fill(0, 0, 1, 1)]
    case 0x2589...0x258F: return [fill(0, 0, CGFloat(0x2590 - value) / 8, 1)]
    case 0x2590: return [fill(0.5, 0, 0.5, 1)]
    case 0x2591...0x2593:
      return [Part(rect: CGRect(x: 0, y: 0, width: 1, height: 1), opacity: CGFloat(value - 0x2590) / 4)]
    case 0x2594: return [fill(0, 0, 1, 0.125)]
    case 0x2595: return [fill(0.875, 0, 0.125, 1)]
    case 0x2596...0x259F: return quarters(filled: quadrants[Int(value - 0x2596)])
    default: return nil
    }
  }

  // ▖ ▗ ▘ ▙ ▚ ▛ ▜ ▝ ▞ ▟ as the quarters each fills: 1 top left, 2 top right, 4 bottom left, 8 bottom right.
  private static let quadrants: [UInt8] = [4, 8, 1, 13, 9, 7, 11, 2, 6, 14]

  private static func quarters(filled: UInt8) -> [Part] {
    [(UInt8(1), 0.0, 0.0), (2, 0.5, 0), (4, 0, 0.5), (8, 0.5, 0.5)].compactMap { bit, x, y in
      filled & bit == 0 ? nil : fill(x, y, 0.5, 0.5)
    }
  }

  private static func fill(_ x: CGFloat, _ y: CGFloat, _ width: CGFloat, _ height: CGFloat) -> Part {
    Part(rect: CGRect(x: x, y: y, width: width, height: height))
  }
}

extension CGContext {
  /// Each edge lands on a whole device pixel, whatever scale or offset the context draws at, so blocks
  /// side by side or row over row meet with no seam.
  public func fill(_ parts: [BlockElement.Part], in cell: CGRect, color: CGColor) {
    for part in parts {
      let device = convertToDeviceSpace(
        CGRect(
          x: cell.minX + part.rect.minX * cell.width, y: cell.minY + part.rect.minY * cell.height,
          width: part.rect.width * cell.width, height: part.rect.height * cell.height))
      let (minX, maxX) = (device.minX.rounded(), device.maxX.rounded())
      let (minY, maxY) = (device.minY.rounded(), device.maxY.rounded())

      setFillColor(color.copy(alpha: color.alpha * part.opacity) ?? color)
      fill(convertToUserSpace(CGRect(x: minX, y: minY, width: maxX - minX, height: maxY - minY)))
    }
  }
}
