import SwiftUI
import VisorKit

nonisolated enum ColorRole {
  case text, muted, accent, info, attention, danger, complete
}

struct SurfaceColors {
  let text: Color
  let muted: Color
  let accent: Color
  let blue: Color
  let yellow: Color
  let red: Color
  /// What completed draws in, as the app and the web do.
  let teal: Color
  /// The empty part of a ring or a stage bar.
  let track: Color
  let button: Color
  let onAccent: Color

  static var theme: SurfaceColors {
    SurfaceColors(
      text: Palette.text, muted: Palette.muted, accent: Palette.accent, blue: Palette.blue, yellow: Palette.yellow,
      red: Palette.red, teal: Palette.teal, track: Palette.panelDark, button: Palette.panelLight,
      onAccent: Palette.onAccent)
  }

  /// For what's drawn on black (Dynamic Island, StandBy): a light theme's dark text and muted give
  /// way to One Dark's, and hues are lifted toward white.
  static var onBlack: SurfaceColors {
    let light = ThemeStore.shared.theme.light
    let lifted = { (color: Color) in light ? color.mix(with: .white, by: 0.45) : color }

    return SurfaceColors(
      text: light ? Color("text", in: .oneDark) : Palette.text,
      muted: light ? Color("muted", in: .oneDark) : Palette.muted,
      accent: lifted(Palette.accent), blue: lifted(Palette.blue), yellow: lifted(Palette.yellow),
      red: lifted(Palette.red), teal: lifted(Palette.teal), track: .white.opacity(0.16), button: .white.opacity(0.1),
      // A lifted accent is pale, so a light theme's own dark text reads on it.
      onAccent: light ? Palette.text : Palette.onAccent)
  }

  func callAsFunction(_ role: ColorRole) -> Color {
    switch role {
    case .text: text
    case .muted: muted
    case .accent: accent
    case .info: blue
    case .attention: yellow
    case .danger: red
    case .complete: teal
    }
  }
}

nonisolated extension NeedKind {
  var symbol: String {
    switch self {
    case .approval: "checkmark.shield"
    case .blocked: "exclamationmark.circle"
    case .question: "questionmark.bubble"
    case .event: "calendar"
    case .todo: "checkmark.square"
    case .review: "eye"
    case .completed: "checkmark"
    case .other: "info.circle"
    }
  }

  var role: ColorRole {
    switch self {
    case .approval, .question: .attention
    case .blocked: .danger
    case .event, .review: .info
    case .todo: .accent
    case .completed: .complete
    case .other: .muted
    }
  }
}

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

extension VoiceActivityAttributes.Phase {
  var role: ColorRole {
    switch self {
    case .speaking: .accent
    case .listening: .text
    case .thinking, .done: .muted
    }
  }
}
