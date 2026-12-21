import Foundation

public struct VncFramebuffer: Sendable {
  public static let bytesPerPixel = 4

  public private(set) var width: Int
  public private(set) var height: Int
  public private(set) var pixels: [UInt8]

  public var bytesPerRow: Int { width * Self.bytesPerPixel }

  public init(width: Int = 0, height: Int = 0) {
    self.width = max(0, width)
    self.height = max(0, height)
    pixels = [UInt8](repeating: 0, count: self.width * self.height * Self.bytesPerPixel)
  }

  public mutating func resize(width: Int, height: Int) {
    let nextWidth = max(0, width)
    let nextHeight = max(0, height)

    guard nextWidth != self.width || nextHeight != self.height else { return }

    self.width = nextWidth
    self.height = nextHeight
    pixels = [UInt8](repeating: 0, count: nextWidth * nextHeight * Self.bytesPerPixel)
  }

  @discardableResult
  public mutating func apply(_ rectangles: [RfbRectangle]) -> [RfbRect] {
    var damaged: [RfbRect] = []
    damaged.reserveCapacity(rectangles.count)

    for rectangle in rectangles {
      switch rectangle {
      case .desktopSize(let newWidth, let newHeight):
        resize(width: newWidth, height: newHeight)
        if width > 0, height > 0 {
          damaged.append(RfbRect(x: 0, y: 0, width: width, height: height))
        }
      case .raw(let rect, let data):
        if let clipped = applyRaw(rect, data: data) {
          damaged.append(clipped)
        }
      case .copyRect(let rect, let srcX, let srcY):
        if let clipped = applyCopyRect(rect, srcX: srcX, srcY: srcY) {
          damaged.append(clipped)
        }
      }
    }

    return damaged
  }

  private mutating func applyRaw(_ rect: RfbRect, data: Data) -> RfbRect? {
    guard rect.width > 0, rect.height > 0, width > 0, height > 0 else { return nil }

    let copyWidth = min(rect.width, width - rect.x)
    let copyHeight = min(rect.height, height - rect.y)

    guard rect.x >= 0, rect.y >= 0, copyWidth > 0, copyHeight > 0 else { return nil }

    let srcRowBytes = rect.width * Self.bytesPerPixel
    let copyRowBytes = copyWidth * Self.bytesPerPixel
    let dstStride = bytesPerRow

    guard data.count >= copyHeight * srcRowBytes else { return nil }

    data.withUnsafeBytes { srcRaw in
      guard let srcBase = srcRaw.baseAddress else { return }

      pixels.withUnsafeMutableBytes { dstRaw in
        guard let dstBase = dstRaw.baseAddress else { return }

        for row in 0..<copyHeight {
          let srcOffset = row * srcRowBytes
          let dstOffset = (rect.y + row) * dstStride + rect.x * Self.bytesPerPixel
          memcpy(dstBase.advanced(by: dstOffset), srcBase.advanced(by: srcOffset), copyRowBytes)
        }
      }
    }

    return RfbRect(x: rect.x, y: rect.y, width: copyWidth, height: copyHeight)
  }

  private mutating func applyCopyRect(_ rect: RfbRect, srcX: Int, srcY: Int) -> RfbRect? {
    guard rect.width > 0, rect.height > 0, width > 0, height > 0 else { return nil }
    guard rect.x >= 0, rect.y >= 0, srcX >= 0, srcY >= 0 else { return nil }

    let copyWidth = min(rect.width, min(width - rect.x, width - srcX))
    let copyHeight = min(rect.height, min(height - rect.y, height - srcY))

    guard copyWidth > 0, copyHeight > 0 else { return nil }

    let rowBytes = copyWidth * Self.bytesPerPixel
    let dstStride = bytesPerRow
    let reverseRows = rect.y > srcY

    pixels.withUnsafeMutableBytes { raw in
      guard let base = raw.baseAddress else { return }

      for step in 0..<copyHeight {
        let row = reverseRows ? (copyHeight - 1 - step) : step
        let srcOffset = (srcY + row) * dstStride + srcX * Self.bytesPerPixel
        let dstOffset = (rect.y + row) * dstStride + rect.x * Self.bytesPerPixel
        memmove(base.advanced(by: dstOffset), base.advanced(by: srcOffset), rowBytes)
      }
    }

    return RfbRect(x: rect.x, y: rect.y, width: copyWidth, height: copyHeight)
  }
}
