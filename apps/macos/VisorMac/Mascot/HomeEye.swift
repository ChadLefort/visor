import SwiftUI
import VisorKit

struct HomeEye: View {
  let eye: MascotEye
  var perked = false
  var covered = false
  let size: CGFloat
  let lift: CGFloat
  @Environment(AppModel.self) private var app
  @Environment(\.appearsActive) private var active
  @Environment(\.windowVisibility) private var window

  var body: some View {
    LivingEye(eye: eye, perked: perked, playing: active && !covered && window.visible, size: size)
      .setsOff(from: app.start.eye)
      .frame(height: size - lift, alignment: .bottom)
  }
}
