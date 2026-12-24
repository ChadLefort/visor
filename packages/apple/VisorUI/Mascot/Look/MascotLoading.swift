import SwiftUI

struct MascotLoading: View {
  var size: CGFloat = 96

  var body: some View {
    ScanningMascot()
      .frame(width: size)
      .frame(maxWidth: .infinity, maxHeight: .infinity)
      .accessibilityElement(children: .ignore)
      .accessibilityLabel("Loading")
  }
}

struct ScanningMascot: View {
  var scanning = true
  @Environment(\.accessibilityReduceMotion) private var still
  @Environment(\.windowVisibility) private var window
  @State private var eye = MascotEye()

  var body: some View {
    let wandering = scanning && !still && window.visible

    MascotMark(look: eye.look)
      .task(id: wandering) {
        if wandering { await eye.wander(scanning: true) } else { eye.look(0, 0) }
      }
  }
}

struct MascotDashes: View {
  var color: Color = Palette.onAccent
  @Environment(\.accessibilityReduceMotion) private var still
  @State private var bright = false

  var body: some View {
    HStack(spacing: 4) {
      ForEach(0..<5, id: \.self) { index in
        RoundedRectangle(cornerRadius: 1)
          .fill(color)
          .frame(width: 6, height: 3)
          .opacity(still || bright ? 1 : 0.35)
          .animation(
            still ? nil : .easeInOut(duration: 0.5).repeatForever().delay(Double(index) * 0.11), value: bright)
      }
    }
    .onAppear { bright = true }
    .accessibilityLabel("Working")
  }
}
