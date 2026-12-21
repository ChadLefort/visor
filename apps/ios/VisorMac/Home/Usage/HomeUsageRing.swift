import SwiftUI
import VisorKit

struct HomeUsageRing: View {
  let tightest: HomeUsageLimit?
  let openPage: (String?) -> Void
  @State private var open = false

  var body: some View {
    Button {
      open.toggle()
    } label: {
      UsageRingFace(tightest: tightest, size: 34)
    }
    .hint(tightest.map { "\($0.label) · \($0.limit.resets)" } ?? "Usage")
    .anchoredPopover(isPresented: $open, arrowEdge: .bottom) {
      HomeUsagePopover { provider in
        open = false
        openPage(provider)
      }
      .failureAlert()
    }
    #if DEBUG
      .showsForCapture("usage", ready: tightest != nil) { open = true }
    #endif
  }
}

struct HomeCornerButtonStyle: ButtonStyle {
  static let size: CGFloat = 44
  @State private var hovered = false

  func makeBody(configuration: Configuration) -> some View {
    let fill = Palette.text.opacity(configuration.isPressed ? 0.1 : hovered ? 0.06 : 0)

    configuration.label
      .foregroundStyle(hovered ? Palette.text : Palette.muted)
      .frame(width: Self.size, height: Self.size)
      .background(Circle().fill(fill).animation(DeskMotion.hover, value: fill))
      .contentShape(.circle)
      .onHover { hovered = $0 }
      .pointerStyle(.link)
  }
}
