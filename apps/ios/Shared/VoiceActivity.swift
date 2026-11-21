import ActivityKit
import Foundation
import VisorKit

/// Asking Visor from the Action button, on the Lock Screen and in the Dynamic Island.
nonisolated struct VoiceActivityAttributes: ActivityAttributes {
  struct ContentState: Codable, Hashable {
    /// listening, thinking, speaking or done.
    var phase: String
    var heard: String
    var reply: String
    /// Sentinel's bars, each from 0 to 1.
    var levels: [Float]

    static let start = ContentState(phase: "listening", heard: "", reply: "", levels: VoiceLevels.resting)

    /// What the island says under the bars.
    var line: String {
      switch phase {
      case "listening": heard.isEmpty ? "Listening…" : heard
      case "thinking": heard
      default: reply
      }
    }
  }
}
