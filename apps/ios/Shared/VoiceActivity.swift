import ActivityKit
import Foundation
import VisorKit

/// Asking Visor from the Action button, on the Lock Screen and in the Dynamic Island.
nonisolated struct VoiceActivityAttributes: ActivityAttributes {
  enum Phase: String, Codable, Hashable {
    case listening, thinking, speaking, done

    var label: String { rawValue.capitalized }
  }

  struct ContentState: Codable, Hashable {
    var phase: Phase
    var heard: String
    var reply: String
    /// Sentinel's bars, each from 0 to 1.
    var levels: [Float]

    static let start = ContentState(phase: .listening, heard: "", reply: "", levels: VoiceLevels.resting)

    /// What the island says under the bars.
    var line: String {
      switch phase {
      case .listening: heard.isEmpty ? "Listening…" : heard
      case .thinking: heard
      case .speaking, .done: reply
      }
    }
  }
}
