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

  public private(set) var spoke = false
  private var noiseFloor: Float = 0
  private var floorSamples = 0
  private var speechStarted: TimeInterval?
  private var lastAbove: TimeInterval = 0
  private var lastSpeech: TimeInterval = 0
  private var steadyLevel: Float?
  private var steadySince: TimeInterval?

  // Measured on an iPhone with no voice processing: a quiet room near 0.006, soft syllables near 0.022.
  private static let minThreshold: Float = 0.02
  private static let floorMultiplier: Float = 2.6
  private static let minSpeech: TimeInterval = 0.12
  /// How long speech can dip below the threshold between syllables and still be one stretch.
  private static let dipTolerance: TimeInterval = 0.2
  private static let maxAmbientLevel: Float = 0.22
  private static let steadyTolerance: Float = 0.025
  private static let steadyHold: TimeInterval = 0.5

  public init(
    pause: TimeInterval = 1.3,
    patience: TimeInterval = 8,
    maxDuration: TimeInterval = 25
  ) {
    self.pause = pause
    self.patience = patience
    self.maxDuration = maxDuration
  }

  private var threshold: Float {
    max(Self.minThreshold, noiseFloor * Self.floorMultiplier)
  }

  /// Feeds a normalized mic RMS level (`0...1`) at `elapsed` seconds since capture started.
  public mutating func feed(level: Float, at elapsed: TimeInterval) -> Outcome {
    let seeded: Bool

    if !spoke, floorSamples == 0, level > 0, level < Self.maxAmbientLevel {
      noiseFloor = level
      floorSamples = 1
      seeded = true
    } else {
      seeded = false
    }

    updateSteadyAmbient(level: level, at: elapsed)

    let activeThreshold = threshold

    if level >= activeThreshold {
      if speechStarted == nil { speechStarted = elapsed }

      lastAbove = elapsed

      if let started = speechStarted, elapsed - started >= Self.minSpeech {
        spoke = true
        lastSpeech = elapsed
      }
    } else {
      if elapsed - lastAbove > Self.dipTolerance { speechStarted = nil }

      // Only what's clearly below speech is the room: quiet words would raise the bar against themselves.
      if !seeded, !spoke, level < Self.maxAmbientLevel, level < activeThreshold / 2 {
        learnFloor(level)
      }
    }

    if spoke {
      if elapsed - lastSpeech >= pause || elapsed >= maxDuration { return .ended }

      return .speaking
    }

    return elapsed >= patience ? .quiet : .waiting
  }

  private mutating func learnFloor(_ level: Float) {
    if floorSamples < 4 {
      noiseFloor = (noiseFloor * Float(floorSamples) + level) / Float(floorSamples + 1)
      floorSamples += 1
    } else {
      noiseFloor = noiseFloor * 0.9 + level * 0.1
    }
  }

  private mutating func updateSteadyAmbient(level: Float, at elapsed: TimeInterval) {
    guard level > 0, level < Self.maxAmbientLevel else {
      steadyLevel = nil
      steadySince = nil

      return
    }

    if let baseline = steadyLevel, abs(level - baseline) <= Self.steadyTolerance {
      steadyLevel = baseline * 0.8 + level * 0.2

      if let since = steadySince, elapsed - since >= Self.steadyHold, level > noiseFloor {
        noiseFloor = noiseFloor * 0.85 + level * 0.15
        floorSamples = max(floorSamples, 4)
      }
    } else {
      steadyLevel = level
      steadySince = elapsed
    }
  }
}
