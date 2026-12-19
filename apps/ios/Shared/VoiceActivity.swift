import ActivityKit
import CoreGraphics
import Foundation
import VisorKit

nonisolated struct VoiceActivityAttributes: ActivityAttributes {
  enum Phase: String, Codable, Hashable {
    case listening, thinking, speaking, done

    var label: String { rawValue.capitalized }
  }

  struct Gaze: Codable, Hashable {
    var x: Int
    var y: Int

    static let ahead = Gaze(x: 0, y: 0)
    static let atBars = Gaze(x: Int(MascotMark.lookingRight.x), y: Int(MascotMark.lookingRight.y))

    var point: CGPoint { CGPoint(x: x, y: y) }
  }

  struct ContentState: Codable, Hashable {
    var phase: Phase
    var heard: String
    var reply: String
    var levels: [Float]
    var look: Gaze

    static let start = ContentState(
      phase: .listening, heard: "", reply: "", levels: VoiceLevels.resting, look: .atBars)

    var line: String {
      switch phase {
      case .listening: heard.isEmpty ? "Listening…" : heard
      case .thinking: heard
      case .speaking, .done: reply
      }
    }
  }
}

extension VoiceActivityAttributes.Phase {
  var role: ColorRole {
    switch self {
    case .speaking: .accent
    case .listening: .text
    case .thinking, .done: .muted
    }
  }
}
