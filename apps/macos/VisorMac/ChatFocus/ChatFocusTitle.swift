import SwiftUI

struct ChatFocusTitle: View {
  let title: String
  let subtitle: String
  @State private var hinting = true
  @State private var shown = 0
  @Environment(\.accessibilityReduceMotion) private var still

  var body: some View {
    VStack(spacing: 2) {
      Text(title)
        .font(.system(size: 15, weight: .semibold))
        .foregroundStyle(Palette.text)
        .accessibilityAddTraits(.isHeader)

      if !subtitle.isEmpty {
        Text(subtitle).font(.system(size: 12)).foregroundStyle(Palette.dim)
      }

      Text("Esc to leave")
        .font(.system(size: 11.5))
        .foregroundStyle(Palette.dim)
        .padding(.horizontal, Space.xs)
        .frame(height: 20)
        .overlay { Capsule().strokeBorder(Palette.borderSubtle) }
        .padding(.top, Space.xxs)
        .opacity(hinting ? 1 : 0)
        .accessibilityHidden(!hinting)
    }
    .lineLimit(1)
    .multilineTextAlignment(.center)
    .readingWidth()
    .padding(.top, Space.sm)
    .padding(.bottom, Space.xxs)
    .contentShape(.rect)
    .onContinuousHover { phase in
      if case .active = phase { shown += 1 }
    }
    .task(id: shown) {
      withAnimation(DeskMotion.fade) { hinting = true }
      try? await Task.sleep(for: .seconds(2.5))
      guard !Task.isCancelled else { return }

      withAnimation(still ? nil : DeskMotion.easeOut(DeskMotion.slow)) { hinting = false }
    }
  }
}
