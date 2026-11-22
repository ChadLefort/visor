import SwiftUI
import VisorKit

/// Which of a surface's colours a status draws in.
enum ColorRole {
  case text, muted, accent, attention, danger, success
}

/// The colours one surface draws statuses with: the theme's in the app, on the Lock Screen and in
/// the widgets, or those that read on the black of the Dynamic Island and StandBy.
struct SurfaceColors {
  let text: Color
  let muted: Color
  let accent: Color
  let yellow: Color
  let red: Color
  let green: Color
  /// The empty part of a ring or a stage bar.
  let track: Color
  /// A quiet button's ground.
  let button: Color

  static var theme: SurfaceColors {
    SurfaceColors(
      text: Palette.text, muted: Palette.muted, accent: Palette.accent, yellow: Palette.yellow, red: Palette.red,
      green: Palette.green, track: Palette.panelDark, button: Palette.panelLight)
  }

  static var onBlack: SurfaceColors {
    SurfaceColors(
      text: OnBlack.text, muted: OnBlack.muted, accent: OnBlack.accent, yellow: OnBlack.yellow, red: OnBlack.red,
      green: OnBlack.green, track: OnBlack.track, button: OnBlack.button)
  }

  func callAsFunction(_ role: ColorRole) -> Color {
    switch role {
    case .text: text
    case .muted: muted
    case .accent: accent
    case .attention: yellow
    case .danger: red
    case .success: green
    }
  }
}

/// How a run or a need looks wherever it shows: the app, the Lock Screen, the island and the widgets.
extension ActivityStatus {
  var symbol: String {
    switch self {
    case .approval: "checkmark.shield"
    case .blocked: "exclamationmark.circle"
    case .question: "questionmark.bubble"
    case .running: "circle.dotted"
    case .reply, .done, .other: "checkmark"
    }
  }

  /// The word the island shows for what the owner's asked to do.
  var word: String {
    switch self {
    case .approval: "Approve"
    case .question: "Reply"
    case .blocked: "Blocked"
    case .running: "Running"
    case .reply: "Unread"
    case .done, .other: "Done"
    }
  }

  var role: ColorRole {
    switch self {
    case .running, .reply: .accent
    case .approval, .question: .attention
    case .blocked: .danger
    case .done, .other: .success
    }
  }
}

/// Sentinel's bars and phase, in the app, on the Lock Screen and in the island.
extension VoiceActivityAttributes.Phase {
  var role: ColorRole {
    switch self {
    case .speaking: .accent
    case .listening: .text
    case .thinking, .done: .muted
    }
  }
}
