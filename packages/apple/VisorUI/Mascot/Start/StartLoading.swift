import SwiftUI
import VisorKit

struct StartEye: View {
  static let caption: CGFloat = 46
  let eye: MascotEye
  let size: CGFloat
  @Environment(AppModel.self) private var app
  @Environment(\.windowVisibility) private var window

  var body: some View {
    LivingEye(eye: eye, perked: false, playing: window.visible, size: size)
      .background { if app.dots { EyeGlow(eye: size, top: .infinity, words: words) } }
      .startStand()
  }

  private var words: ClosedRange<CGFloat> {
    let middle = size / 2 + Self.caption

    return middle - 10...middle + 10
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
          .offset(y: size / 2 + StartEye.caption)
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
