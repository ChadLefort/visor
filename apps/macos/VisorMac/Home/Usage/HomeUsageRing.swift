import SwiftUI
import VisorKit

struct HomeUsageRing: View {
  let limits: [HomeUsageLimit]
  let size: CGFloat
  let openPage: (String?) -> Void
  @State private var open = false

  var body: some View {
    Button {
      open.toggle()
    } label: {
      UsageRingFace(limits: limits, size: size)
    }
    .hint(limits.isEmpty ? "Usage" : HomeUsageLimit.summary(limits))
    .anchoredPopover(isPresented: $open, arrowEdge: .bottom) {
      HomeUsagePopover { provider in
        open = false
        openPage(provider)
      }
      .failureAlert()
    }
  }
}

struct HomeCornerButtonStyle: ButtonStyle {
  @State private var hovered = false

  func makeBody(configuration: Configuration) -> some View {
    let fill = Palette.text.opacity(configuration.isPressed ? 0.1 : hovered ? 0.06 : 0)

    configuration.label
      .foregroundStyle(hovered ? Palette.text : Palette.muted)
      .frame(width: ControlHeight.regular, height: ControlHeight.regular)
      .background(Circle().fill(fill).animation(DeskMotion.hover, value: fill))
      .contentShape(.circle)
      .onHover { hovered = $0 }
      .pointerStyle(.link)
  }
}
