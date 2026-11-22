import SwiftUI
import VisorKit

/// Which of a surface's colours a status draws in.
enum ColorRole {
  case text, muted, accent, attention, danger, complete
}

/// The colours one surface draws statuses with: the theme's in the app, on the Lock Screen and in
/// the widgets, or those that read on the black of the Dynamic Island and StandBy.
struct SurfaceColors {
  let text: Color
  let muted: Color
  let accent: Color
  let yellow: Color
  let red: Color
  /// What completed draws in, as the app and the web do.
  let teal: Color
  /// The empty part of a ring or a stage bar.
  let track: Color
  /// A quiet button's ground.
  let button: Color
  /// Text on an accent ground.
  let onAccent: Color

  static var theme: SurfaceColors {
    SurfaceColors(
      text: Palette.text, muted: Palette.muted, accent: Palette.accent, yellow: Palette.yellow, red: Palette.red,
      teal: Palette.teal, track: Palette.panelDark, button: Palette.panelLight, onAccent: Palette.onAccent)
  }

  /// For what's drawn on black: the Dynamic Island, which stays black on every theme, and StandBy. A
  /// dark theme's own colours read there; a light theme's text and muted are dark, so they give way to
  /// One Dark's, and its hues are lifted toward white.
  static var onBlack: SurfaceColors {
    let light = ThemeStore.shared.theme.light
    let lifted = { (color: Color) in light ? color.mix(with: .white, by: 0.45) : color }

    return SurfaceColors(
      text: light ? Color("text", in: .oneDark) : Palette.text,
      muted: light ? Color("muted", in: .oneDark) : Palette.muted,
      accent: lifted(Palette.accent), yellow: lifted(Palette.yellow), red: lifted(Palette.red),
      teal: lifted(Palette.teal), track: .white.opacity(0.16), button: .white.opacity(0.1),
      // A lifted accent is pale, so a light theme's own dark text reads on it.
      onAccent: light ? Palette.text : Palette.onAccent)
  }

  func callAsFunction(_ role: ColorRole) -> Color {
    switch role {
    case .text: text
    case .muted: muted
    case .accent: accent
    case .attention: yellow
    case .danger: red
    case .complete: teal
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
    case .reply, .completed, .done, .other: "checkmark"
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
    case .completed: "Finished"
    case .done, .other: "Done"
    }
  }

  var role: ColorRole {
    switch self {
    case .running, .reply: .accent
    case .approval, .question: .attention
    case .blocked: .danger
    case .completed: .complete
    case .done, .other: .muted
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
