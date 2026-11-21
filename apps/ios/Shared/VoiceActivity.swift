import ActivityKit
import Foundation

/// Asking Visor from the Action button, on the Lock Screen and in the Dynamic Island.
nonisolated struct VoiceActivityAttributes: ActivityAttributes {
  struct ContentState: Codable, Hashable {
    /// listening, thinking, speaking or done.
    var phase: String
    var heard: String
    var reply: String
    /// Sentinel's bars, each from 0 to 1.
    var levels: [Float]

    static let bars = 13

    static let start = ContentState(
      phase: "listening", heard: "", reply: "", levels: Array(repeating: 0.1, count: bars))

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
