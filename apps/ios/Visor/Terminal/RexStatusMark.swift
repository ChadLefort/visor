import SwiftUI
import VisorKit

/// What the program in a Rex pane reports, drawn as the app draws a conversation's state: a spinner
/// while it works, and the owner's attention for a program that waits on them. A program with
/// nothing to say shows nothing.
struct RexStatusMark: View {
  let status: RexStatus

  var body: some View {
    if let mark = activity, let label = status.label {
      Group {
        if mark == .running {
          ProgressView().controlSize(.mini).tint(Palette.accent)
        } else {
          Image(systemName: mark.symbol).foregroundStyle(SurfaceColors.theme(mark.role))
        }
      }
      .font(.system(size: 13, weight: .semibold))
      .frame(width: 16, height: 16)
      .accessibilityElement()
      .accessibilityLabel(label)
    }
  }

  private var activity: ActivityStatus? {
    switch status {
    case .working: .running
    case .blocked: .question
    case .error: .blocked
    case .done: .completed
    case .idle: nil
    }
  }
}
