import Foundation

/// When the owner's turn to talk ends: a pause after words, or nothing said for a while. Sentinel,
/// Ask Visor and dictation each wait their own way, and their tunables live here together.
public struct VoiceTurn: Sendable, Hashable {
  public enum Outcome: Sendable, Hashable {
    case waiting, said, quiet
  }

  /// How long a pause after words ends the turn.
  public let pause: TimeInterval
  /// How long it listens with nothing said before giving up; nil listens until it's stopped.
  public let patience: TimeInterval?
  /// How often the mic's words are looked at.
  public let check: Duration

  /// Sentinel's conversation, which rests after ten quiet seconds.
  public static let conversation = VoiceTurn(pause: 1.3, patience: 10, check: .milliseconds(150))
  /// One question from the Action button.
  public static let question = VoiceTurn(pause: 1.3, patience: 8, check: .milliseconds(150))
  /// Dictating into a field or a terminal, a little more patient with pauses.
  public static let dictation = VoiceTurn(pause: 1.6, patience: nil, check: .milliseconds(200))

  public func outcome(heard: String, sinceWords: TimeInterval, listening: TimeInterval) -> Outcome {
    if !heard.isEmpty { return sinceWords > pause ? .said : .waiting }

    if let patience, listening > patience { return .quiet }

    return .waiting
  }

  /// Whether what the mic heard is Visor's own reply coming back, misheard a little: most of its words,
  /// in order. One word on its own is the owner's, since a "yes" may well be in the reply too.
  public static func isEcho(_ heard: String, of reply: String) -> Bool {
    let said = words(heard)
    let spoken = words(reply)

    guard said.count >= 2, !spoken.isEmpty else { return false }

    // The longest run of the reply's words, in order, that the heard words follow.
    var row = Array(repeating: 0, count: spoken.count + 1)

    for word in said {
      var previous = 0

      for index in spoken.indices {
        let above = row[index + 1]

        row[index + 1] = word == spoken[index] ? previous + 1 : max(row[index + 1], row[index])
        previous = above
      }
    }

    return Double(row[spoken.count]) >= Double(said.count) * 0.75
  }

  private static func words(_ text: String) -> [String] {
    text.lowercased().split { !$0.isLetter && !$0.isNumber && $0 != "'" }.map(String.init)
  }

  /// Words dictated after what was already typed, with a space between unless one's there.
  public static func typing(_ heard: String, after typed: String) -> String {
    typed.isEmpty || typed.hasSuffix(" ") || typed.hasSuffix("\n") ? typed + heard : typed + " " + heard
  }
}

/// Sentinel's level bars, which the voice screen and the Dynamic Island draw the same.
public enum VoiceLevels {
  public static let count = 13
  public static let resting: [Float] = Array(repeating: 0.1, count: count)
  /// The flat dashes while Visor thinks.
  public static let thinking: [Float] = Array(repeating: 0.05, count: count)

  /// The bars after the mic's latest level, the oldest dropping off the front.
  public static func pushing(_ level: Float, onto levels: [Float]) -> [Float] {
    Array(levels.dropFirst()) + [max(0.08, level)]
  }

  /// The clip's bars moving while it plays, `at` seconds in.
  public static func pulse(_ bars: [Float], at: TimeInterval) -> [Float] {
    bars.enumerated().map { index, bar in bar * Float(0.6 + 0.4 * abs(sin(at * 9 + Double(index)))) }
  }
}
