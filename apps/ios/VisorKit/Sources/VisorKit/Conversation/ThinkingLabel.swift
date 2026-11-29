import Foundation

public enum ThinkingLabel {
  /// Waiting for the model and its thinking read the same, so the label doesn't jump between them.
  public static func label(retrying: Bool) -> String { retrying ? "retrying" : "thinking" }

  public static func elapsed(_ seconds: Int) -> String {
    seconds < 60 ? "\(seconds)s" : "\(seconds / 60)m \(seconds % 60)s"
  }

  struct Shimmer: Decodable, Sendable {
    let periodMs: Double
    let staggerMs: Double
    let peak: Double
    let rise: Double
    let fall: Double
  }

  private static var pass: Shimmer { Contract.shared.shimmer }

  public static var period: Double { pass.periodMs / 1000 }
  public static var stagger: Double { pass.staggerMs / 1000 }
  public static var peak: Double { pass.peak }
  static var rise: Double { pass.rise }
  static var fall: Double { pass.fall }

  public static func shimmer(letter index: Int, at seconds: Double) -> Double {
    let started = seconds - Double(index) * stagger

    guard started > 0 else { return 0 }

    let through = started.truncatingRemainder(dividingBy: period) / period

    if through < rise { return peak * through / rise }

    if through < fall { return peak * (fall - through) / (fall - rise) }

    return 0
  }
}
