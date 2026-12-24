import SwiftUI
import VisorKit

struct HomeEye: View {
  let eye: MascotEye
  var perked = false
  var covered = false
  let size: CGFloat
  let lift: CGFloat
  let words: ClosedRange<CGFloat>
  @Environment(AppModel.self) private var app
  @Environment(\.appearsActive) private var active
  @Environment(\.windowVisibility) private var window

  var body: some View {
    LivingEye(eye: eye, perked: perked, playing: active && !covered && window.visible, size: size)
      .background {
        if app.dots { HomeGlow(eye: size, words: words).mounted(at: .overlays) }
      }
      .setsOff(from: app.start.eye)
      .frame(height: size - lift, alignment: .bottom)
  }
}

private struct HomeGlow: View {
  let eye: CGFloat
  let words: ClosedRange<CGFloat>

  var body: some View {
    GeometryReader { room in
      EyeGlow(eye: eye, top: room.frame(in: .named(HomeSizes.page)).midY.rounded(), words: words)
        .position(x: room.size.width / 2, y: room.size.height / 2)
    }
  }
}
