import Foundation

public enum DitherNoise {
  public static func at(_ x: Double, _ y: Double) -> Double {
    let wave = sin(x * 127.1 + y * 311.7) * 43758.5453

    return wave - wave.rounded(.down)
  }
}
