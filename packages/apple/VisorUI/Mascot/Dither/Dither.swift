import CoreGraphics
import Foundation
import VisorKit

nonisolated enum Dither {
  static let bayer: [Double] = {
    var grid = [[0]]

    while grid.count < 8 {
      let half = grid.count

      grid = (0..<half * 2).map { y in
        (0..<half * 2).map { x in 4 * grid[y % half][x % half] + [[0, 2], [3, 1]][y / half][x / half] }
      }
    }

    return grid.flatMap { $0 }.map { (Double($0) + 0.5) / 64 }
  }()

  static func threshold(_ x: Int, _ y: Int) -> Int { (y & 7) << 3 | (x & 7) }

  static func noise(_ x: Double, _ y: Double) -> Double {
    let wave = sin(x * 127.1 + y * 311.7) * 43758.5453

    return wave - wave.rounded(.down)
  }

  static func image(_ dots: [UInt32], width: Int, height: Int) -> CGImage? {
    let data = dots.withUnsafeBytes { Data($0) }

    return CGDataProvider(data: data as CFData).flatMap { provider in
      CGImage(
        width: width, height: height, bitsPerComponent: 8, bitsPerPixel: 32, bytesPerRow: width * 4,
        space: CGColorSpace(name: CGColorSpace.sRGB) ?? CGColorSpaceCreateDeviceRGB(),
        bitmapInfo: CGBitmapInfo(rawValue: CGImageAlphaInfo.premultipliedLast.rawValue), provider: provider,
        decode: nil, shouldInterpolate: false, intent: .defaultIntent)
    }
  }
}

nonisolated struct DitherInks: Hashable, Sendable {
  let shell: SIMD3<Double>
  let shade: SIMD3<Double>
  let hollow: SIMD3<Double>?
  let accent: SIMD3<Double>
  let ground: SIMD3<Double>

  init(_ theme: VisorTheme) {
    func color(_ key: String) -> SIMD3<Double> {
      let rgb = (theme.palette[key] ?? VisorTheme.oneDark.palette[key]).flatMap(RGB.init(hex:))

      return rgb.map { SIMD3(Double($0.red), Double($0.green), Double($0.blue)) } ?? .zero
    }

    let text = color("text")
    let page = color("bg")
    let lit = text.sum() > page.sum()

    shell = lit ? text : page
    shade = (lit ? page : text) * 0.55
    hollow = lit ? nil : color("dim")
    accent = color("accent")
    ground = page + (color("dim") - page) * 0.66
  }

  static func dot(_ ink: SIMD3<Double>, strength: Double = 1) -> UInt32 {
    let color = ink * strength

    return UInt32(color.x.rounded()) | UInt32(color.y.rounded()) << 8 | UInt32(color.z.rounded()) << 16
      | UInt32((strength * 255).rounded()) << 24
  }
}
