import SwiftUI

struct BotColumns<Main: View, Side: View>: View {
  var least: CGFloat = 760
  var gap = Space.md
  @ViewBuilder let main: Main
  @ViewBuilder let side: Side
  @State private var width: CGFloat = 0

  var body: some View {
    let beside = width >= least
    let columns =
      beside
      ? AnyLayout(HStackLayout(alignment: .top, spacing: gap))
      : AnyLayout(VStackLayout(alignment: .leading, spacing: gap))

    columns {
      main.frame(maxWidth: .infinity)
      VStack(spacing: gap) { side }.frame(width: beside ? (width - gap) * 3 / 8 : nil)
    }
    .frame(maxWidth: .infinity)
    .onGeometryChange(for: CGFloat.self, of: \.size.width) { width = $0 }
  }
}
