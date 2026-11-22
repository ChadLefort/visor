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

  /// One shimmer's pass, which each letter starts `stagger` after the one before.
  public static let period = 2.8
  public static let stagger = 0.06
  /// The most the text colour shows over a letter, halfway up the pass.
  public static let peak = 0.65

  /// How much of the text colour shows over letter `index` `seconds` after the shimmer started: up
  /// to `peak` and back over the first 36% of each pass, then nothing until the next.
  public static func shimmer(letter index: Int, at seconds: Double) -> Double {
    let started = seconds - Double(index) * stagger

    guard started > 0 else { return 0 }

    let through = started.truncatingRemainder(dividingBy: period) / period

    if through < 0.18 { return peak * through / 0.18 }

    if through < 0.36 { return peak * (0.36 - through) / 0.18 }

    return 0
  }
}
