import Foundation

/// A `#rrggbb` colour's red, green and blue, the one way the app and the terminal read a hex colour.
public struct RGB: Hashable, Sendable {
  public let red: UInt8
  public let green: UInt8
  public let blue: UInt8

  /// Reads `#rrggbb`, or `rrggbb` as GitHub sends a label's colour.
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

  /// WCAG's contrast ratio between two colours, as the web's `contrast` works it out.
  public func contrast(with other: RGB) -> Double {
    let (light, dark) = (max(luminance, other.luminance), min(luminance, other.luminance))

    return (light + 0.05) / (dark + 0.05)
  }
}

extension VisorTheme {
  /// A palette key's `#rrggbb` colour, or One Dark's for a key a theme the owner made leaves out.
  public func hex(_ key: String) -> String? { palette[key] ?? Self.oneDark.palette[key] }

  /// Text on the accent: whichever of the background, the text colour and white reads best on it,
  /// as the web's `onAccent` picks it.
  public var onAccent: String {
    guard let accent = hex("accent").flatMap(RGB.init(hex:)) else { return "#ffffff" }

    let candidates = [hex("bg"), hex("text"), "#ffffff"].compactMap { $0 }
    let contrast = { (candidate: String) in RGB(hex: candidate)?.contrast(with: accent) ?? 0 }

    return candidates.max { contrast($0) < contrast($1) } ?? "#ffffff"
  }
}
