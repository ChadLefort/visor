import Foundation

/// The row a reply starts from before any of its text shows, as the web's `WorkingMessage.tsx` and
/// `working-message.css` draw it.
public enum ThinkingLabel {
  /// Waiting for the model and its thinking read the same, so the label doesn't jump between them.
  public static func label(retrying: Bool) -> String { retrying ? "retrying" : "thinking" }

  /// How long the reply has been under way: `12s`, `1m 5s`.
  public static func elapsed(_ seconds: Int) -> String {
    seconds < 60 ? "\(seconds)s" : "\(seconds / 60)m \(seconds % 60)s"
  }

  /// The shimmer as the web draws it, from `packages/shared/src/working-shimmer.ts`.
  struct Shimmer: Decodable, Sendable {
    let periodMs: Double
    let staggerMs: Double
    let peak: Double
    let rise: Double
    let fall: Double
  }

  private static var pass: Shimmer { Contract.shared.shimmer }

  /// One shimmer's pass in seconds, which each letter starts `stagger` after the one before.
  public static var period: Double { pass.periodMs / 1000 }
  public static var stagger: Double { pass.staggerMs / 1000 }
  /// The most the text colour shows over a letter, a `rise` share of the way through a pass.
  public static var peak: Double { pass.peak }
  static var rise: Double { pass.rise }
  static var fall: Double { pass.fall }

  /// How much of the text colour shows over letter `index` `seconds` after the shimmer started: up
  /// to `peak` and back by `fall` of each pass, then nothing until the next.
  public static func shimmer(letter index: Int, at seconds: Double) -> Double {
    let started = seconds - Double(index) * stagger

    guard started > 0 else { return 0 }

    let through = started.truncatingRemainder(dividingBy: period) / period

    if through < rise { return peak * through / rise }

    if through < fall { return peak * (fall - through) / (fall - rise) }

    return 0
  }
}
