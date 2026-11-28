import ActivityKit
import CoreGraphics
import Foundation
import VisorKit

/// Asking Visor from the Action button, on the Lock Screen and in the Dynamic Island.
nonisolated struct VoiceActivityAttributes: ActivityAttributes {
  enum Phase: String, Codable, Hashable {
    case listening, thinking, speaking, done

    var label: String { rawValue.capitalized }
  }

  /// Where the mascot's eye looks, in whole mark pixels as `MascotEye` moves it in the app: at the
  /// bars while the owner talks, side to side while Visor thinks, ahead while it speaks.
  struct Gaze: Codable, Hashable {
    var x: Int
    var y: Int

    static let ahead = Gaze(x: 0, y: 0)
    /// Toward the bars, which sit to the mark's right.
    static let atBars = Gaze(x: Int(MascotMark.lookingRight.x), y: Int(MascotMark.lookingRight.y))

    var point: CGPoint { CGPoint(x: x, y: y) }
  }

  struct ContentState: Codable, Hashable {
    var phase: Phase
    var heard: String
    var reply: String
    /// The mascot's bars, each from 0 to 1.
    var levels: [Float]
    var look: Gaze

    static let start = ContentState(
      phase: .listening, heard: "", reply: "", levels: VoiceLevels.resting, look: .atBars)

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
