import Foundation

/// Adaptive mic-level voice activity detector for hands-off Whisper turns (such as the Action button),
/// tracking room noise so steady background hum doesn't hold a turn open while brief clicks don't
/// false-trigger speech.
public struct SpeechActivity: Sendable {
  public enum Outcome: Equatable, Sendable {
    case waiting
    case speaking
    case ended
    case quiet
  }

  public let pause: TimeInterval
  public let patience: TimeInterval
  public let maxDuration: TimeInterval
  public let minThreshold: Float
  public let floorMultiplier: Float
  public let minSpeech: TimeInterval

  public private(set) var spoke = false
  public private(set) var noiseFloor: Float = 0
  private var floorSamples = 0
  private var speechStarted: TimeInterval?
  private var lastSpeech: TimeInterval = 0

  private static let maxAmbientLevel: Float = 0.22

  public init(
    pause: TimeInterval = 1.3,
    patience: TimeInterval = 8,
    maxDuration: TimeInterval = 25,
    minThreshold: Float = 0.08,
    floorMultiplier: Float = 2.6,
    minSpeech: TimeInterval = 0.12
  ) {
    self.pause = pause
    self.patience = patience
    self.maxDuration = maxDuration
    self.minThreshold = minThreshold
    self.floorMultiplier = floorMultiplier
    self.minSpeech = minSpeech
  }

  public var threshold: Float {
    max(minThreshold, noiseFloor * floorMultiplier)
  }

  /// Feeds a normalized mic RMS level (`0...1`) at `elapsed` seconds since capture started.
  public mutating func feed(level: Float, at elapsed: TimeInterval) -> Outcome {
    let activeThreshold = threshold

    if level >= activeThreshold {
      if speechStarted == nil { speechStarted = elapsed }

      if let started = speechStarted, elapsed - started >= minSpeech {
        spoke = true
        lastSpeech = elapsed
      }
    } else {
      speechStarted = nil

      if !spoke, level < Self.maxAmbientLevel {
        if floorSamples < 4 {
          noiseFloor = (noiseFloor * Float(floorSamples) + level) / Float(floorSamples + 1)
          floorSamples += 1
        } else {
          noiseFloor = noiseFloor * 0.9 + level * 0.1
        }
      }
    }

    if spoke {
      if elapsed - lastSpeech >= pause || elapsed >= maxDuration { return .ended }

      return .speaking
    }

    return elapsed >= patience ? .quiet : .waiting
  }
}
