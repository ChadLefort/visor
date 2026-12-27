import SwiftUI

struct CountBadge: View {
  let count: Int

  var body: some View {
    Text(count > 99 ? "99+" : "\(count)")
      .font(.mono(.caption, weight: .semibold))
      .contentTransition(.numericText(value: Double(count)))
      .animation(DeskMotion.enter, value: count)
      .foregroundStyle(Palette.onAccent)
      .padding(.horizontal, Space.xxs)
      .frame(minWidth: 16, minHeight: 16)
      .background(Palette.accent, in: .capsule)
      .accessibilityHidden(true)
  }
}

extension View {
  func countBadge(_ count: Int?) -> some View {
    overlay(alignment: .topTrailing) {
      if let count, count > 0 { CountBadge(count: count).fixedSize().padding(2) }
    }
  }
}
