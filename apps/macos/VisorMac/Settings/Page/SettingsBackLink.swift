import SwiftUI

struct SettingsBackLink: View {
  let title: String
  let back: () -> Void

  var body: some View {
    Button(action: back) {
      HStack(spacing: Space.xxs) {
        Image(systemName: "chevron.left").font(.system(size: 13, weight: .semibold))
        Text(title).font(.desk(.body, weight: .medium))
      }
      .padding(.horizontal, Space.xs)
      .frame(height: ControlHeight.regular)
    }
    .buttonStyle(QuietButtonStyle())
    .accessibilityLabel("Back to \(title)")
  }
}
