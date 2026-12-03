import SwiftUI
import VisorKit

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
