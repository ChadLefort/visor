import SwiftUI
import VisorKit

struct StartEye: View {
  let eye: MascotEye
  let size: CGFloat
  @Environment(AppModel.self) private var app
  @Environment(\.windowVisibility) private var window

  var body: some View {
    LivingEye(eye: eye, perked: false, playing: window.visible, size: size)
      .background { if app.dots { EyeGlow(eye: size, top: .infinity, words: size / 2 + 20...size / 2 + 40) } }
      .startStand()
  }
}

struct StartLoading: View {
  let caption: String
  let size: CGFloat
  @Environment(\.accessibilityReduceMotion) private var still
  @State private var eye = MascotEye()
  @State private var waited = false

  var body: some View {
    StartEye(eye: eye, size: size)
      .overlay {
        Text(caption)
          .font(.subheadline)
          .foregroundStyle(Palette.muted)
          .lineLimit(1)
          .fixedSize()
          .offset(y: size / 2 + 30)
          .opacity(waited ? 1 : 0)
          .animation(.easeOut(duration: 0.26).delay(0.6), value: waited)
      }
      .onAppear { waited = true }
      .task { if !still { await eye.wander(scanning: true) } }
      .frame(maxWidth: .infinity, maxHeight: .infinity)
      .accessibilityElement(children: .ignore)
      .accessibilityLabel(caption)
  }
}
