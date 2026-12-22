import Foundation

public struct VoiceTurn: Sendable, Hashable {
  public enum Outcome: Sendable, Hashable {
    case waiting, said, quiet
  }

  public let pause: TimeInterval
  public let patience: TimeInterval
  public let check: Duration

  public static let conversation = VoiceTurn(
    pause: Contract.shared.dictation.turn.pauseSeconds, patience: 10, check: .milliseconds(150))
  public static let question = VoiceTurn(
    pause: Contract.shared.dictation.turn.pauseSeconds, patience: 8, check: .milliseconds(150))

  public func outcome(heard: String, sinceWords: TimeInterval, listening: TimeInterval) -> Outcome {
    if !heard.isEmpty { return sinceWords > pause ? .said : .waiting }

    return listening > patience ? .quiet : .waiting
  }

  /// Whether what the mic heard is Visor's own reply coming back, misheard a little: most of its words,
  /// in order. One word on its own is the owner's, since a "yes" may well be in the reply too.
  public static func isEcho(_ heard: String, of reply: String) -> Bool {
    let said = words(heard)
    let spoken = words(reply)

    guard said.count >= 2, !spoken.isEmpty else { return false }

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

  public static func typing(_ heard: String, after typed: String) -> String {
    typed.isEmpty || typed.hasSuffix(" ") || typed.hasSuffix("\n") ? typed + heard : typed + " " + heard
  }
}

public enum VoiceLevels {
  public static var count: Int { Contract.shared.dictation.bars }
  public static let resting: [Float] = Array(repeating: 0.1, count: count)
  public static let thinking: [Float] = Array(repeating: 0.05, count: count)

  public static func pushing(_ level: Float, onto levels: [Float]) -> [Float] {
    Array(levels.dropFirst()) + [max(Contract.shared.dictation.levelFloor, level)]
  }

  public static func pulse(_ bars: [Float], at: TimeInterval) -> [Float] {
    bars.enumerated().map { index, bar in bar * Float(0.6 + 0.4 * abs(sin(at * 9 + Double(index)))) }
  }
}
