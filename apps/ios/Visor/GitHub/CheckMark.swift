import SwiftUI
import VisorKit

extension Palette {
  static func check(_ state: GithubCheckState) -> Color {
    switch state {
    case .failed: red
    case .running: yellow
    case .passed: green
    case .neutral, .none: dim
    }
  }
}

struct CheckMark: View {
  let state: GithubCheckState
  var size: CGFloat = 15

  var body: some View {
    Image(systemName: symbol)
      .font(.system(size: size, weight: .semibold))
      .foregroundStyle(Palette.check(state))
      .frame(width: size + 5)
      .accessibilityLabel(state.label)
  }

  private var symbol: String {
    switch state {
    case .failed: "xmark.circle.fill"
    case .running: "circle.dotted"
    case .passed: "checkmark.circle.fill"
    case .neutral: "minus.circle"
    case .none: "circle"
    }
  }
}
