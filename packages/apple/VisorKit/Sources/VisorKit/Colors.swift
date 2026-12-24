import Foundation

public struct RGB: Hashable, Sendable {
  public let red: UInt8
  public let green: UInt8
  public let blue: UInt8

  public init(red: UInt8, green: UInt8, blue: UInt8) {
    self.red = red
    self.green = green
    self.blue = blue
  }

  public init?(hex: String) {
    let digits = hex.hasPrefix("#") ? hex.dropFirst() : Substring(hex)

    guard digits.count == 6, digits.allSatisfy(\.isHexDigit), let value = UInt32(digits, radix: 16) else {
      return nil
    }

    red = UInt8(value >> 16 & 0xFF)
    green = UInt8(value >> 8 & 0xFF)
    blue = UInt8(value & 0xFF)
  }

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

  public var hex: String { String(format: "#%02x%02x%02x", red, green, blue) }

  public func mixed(toward other: RGB, by share: Double) -> RGB {
    let mix = { (from: UInt8, to: UInt8) in UInt8((Double(from) + (Double(to) - Double(from)) * share).rounded()) }

    return RGB(red: mix(red, other.red), green: mix(green, other.green), blue: mix(blue, other.blue))
  }
}

struct ReadableRule: Decodable, Sendable {
  let surfaces: [String]
  let contrast: Double
}

extension VisorTheme {
  public func hex(_ key: String) -> String? { palette[key] ?? Self.oneDark.palette[key] }

  public func calendar(_ tint: CalendarTint) -> String {
    switch tint {
    case .named("rose"):
      guard let purple = RGB(hex: readable(hex("purple") ?? "")), let red = RGB(hex: readable(hex("red") ?? "")) else {
        return readable(hex("red") ?? "")
      }

      return purple.mixed(toward: red, by: Contract.shared.roseRedShare).hex
    case .named(let name): return readable(hex(name) ?? "")
    case .source(let color): return readable(color)
    }
  }

  public func readable(_ color: String) -> String {
    guard let base = RGB(hex: color) else { return color }

    return readable(base, on: Contract.shared.readable.surfaces.compactMap { hex($0).flatMap(RGB.init(hex:)) }).hex
  }

  public func readable(_ base: RGB, on surfaces: [RGB]) -> RGB {
    let toward = light ? RGB(red: 0, green: 0, blue: 0) : RGB(red: 255, green: 255, blue: 255)
    let contrast = Contract.shared.readable.contrast
    var adjusted = base
    var share = 0.0

    while !surfaces.allSatisfy({ adjusted.contrast(with: $0) >= contrast }) && share < 1 {
      share = min(1, share + 0.05)
      adjusted = base.mixed(toward: toward, by: share)
    }

    return adjusted
  }

  public var onAccent: String {
    guard let accent = hex("accent").flatMap(RGB.init(hex:)) else { return "#ffffff" }

    let candidates = [hex("bg"), hex("text"), "#ffffff"].compactMap { $0 }
    let contrast = { (candidate: String) in RGB(hex: candidate)?.contrast(with: accent) ?? 0 }

    return candidates.max { contrast($0) < contrast($1) } ?? "#ffffff"
  }
}
