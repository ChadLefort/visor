import SwiftUI

struct ChatFocusTitle: View {
  let title: String
  let place: String
  @State private var arrived = false
  @State private var hinting = true
  @State private var pointed = 0

  var body: some View {
    HStack(alignment: .firstTextBaseline, spacing: Space.sm) {
      Text(title)
        .font(.desk(.reading, weight: .semibold))
        .foregroundStyle(Palette.text)
        .accessibilityAddTraits(.isHeader)

      ZStack(alignment: .leading) {
        Text(place).opacity(hinting ? 0 : 1)
        Text("Esc to leave").opacity(hinting ? 1 : 0).accessibilityHidden(!hinting)
      }
      .font(.desk(.caption))
      .foregroundStyle(Palette.dim)
      .fixedSize()
    }
    .lineLimit(1)
    .contentShape(.rect)
    .opacity(arrived ? 1 : 0)
    .onAppear { withAnimation(DeskMotion.fade) { arrived = true } }
    .onContinuousHover { phase in
      if case .active = phase { pointed += 1 }
    }
    .task(id: pointed) {
      withAnimation(DeskMotion.fade) { hinting = true }
      try? await Task.sleep(for: .seconds(2.5))
      guard !Task.isCancelled else { return }

      withAnimation(DeskMotion.fade) { hinting = false }
    }
  }
}
