import Foundation

public struct RGB: Hashable, Sendable {
  public let red: UInt8
  public let green: UInt8
  public let blue: UInt8

  public init?(hex: String) {
    let digits = hex.hasPrefix("#") ? hex.dropFirst() : Substring(hex)

    guard digits.count == 6, digits.allSatisfy(\.isHexDigit), let value = UInt32(digits, radix: 16) else {
      return nil
    }

    red = UInt8(value >> 16 & 0xFF)
    green = UInt8(value >> 8 & 0xFF)
    blue = UInt8(value & 0xFF)
  }

  /// WCAG's relative luminance, 0 for black to 1 for white, as the web's `luminance` reads it.
  public var luminance: Double {
    let linear = [red, green, blue].map { channel -> Double in
      let c = Double(channel) / 255

      return c <= 0.03928 ? c / 12.92 : pow((c + 0.055) / 1.055, 2.4)
    }

    return 0.2126 * linear[0] + 0.7152 * linear[1] + 0.0722 * linear[2]
  }

  public func contrast(with other: RGB) -> Double {
    let (light, dark) = (max(luminance, other.luminance), min(luminance, other.luminance))

    return (light + 0.05) / (dark + 0.05)
  }
}

extension VisorTheme {
  public func hex(_ key: String) -> String? { palette[key] ?? Self.oneDark.palette[key] }

  public var onAccent: String {
    guard let accent = hex("accent").flatMap(RGB.init(hex:)) else { return "#ffffff" }

    let candidates = [hex("bg"), hex("text"), "#ffffff"].compactMap { $0 }
    let contrast = { (candidate: String) in RGB(hex: candidate)?.contrast(with: accent) ?? 0 }

    return candidates.max { contrast($0) < contrast($1) } ?? "#ffffff"
  }
}
