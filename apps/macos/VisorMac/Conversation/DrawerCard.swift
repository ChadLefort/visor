import SwiftUI

struct DrawerCard<Content: View>: View {
  let title: String
  @ViewBuilder let content: Content

  init(_ title: String, @ViewBuilder content: () -> Content) {
    self.title = title
    self.content = content()
  }

  var body: some View {
    VStack(alignment: .leading, spacing: 0) {
      Text(title)
        .font(.desk(.caption, weight: .semibold))
        .tracking(0.5)
        .textCase(.uppercase)
        .foregroundStyle(Palette.muted)
        .accessibilityAddTraits(.isHeader)
        .padding(.top, Space.md)
        .padding(.bottom, Space.xs)

      content
    }
    .font(.desk(.row))
    .padding(.horizontal, 18)
    .padding(.bottom, Space.sm)
    .frame(maxWidth: .infinity, alignment: .leading)
    .boardCard()
  }
}

extension View {
  func drawerRow() -> some View {
    frame(maxWidth: .infinity, minHeight: 38, alignment: .leading).cardHairline()
  }

  func floatingPanel(
    radius: CGFloat = 20, fill: Color = WindowLayer.sidebar, over backing: GlassBacking = .desktop
  ) -> some View {
    let shape = RoundedRectangle(cornerRadius: radius, style: .continuous)
    let inner = shape.inset(by: 1)

    return floatingGlass(fill, in: shape, over: backing)
      .overlay { shape.strokeBorder(Palette.text.opacity(0.1)) }
      .overlay { inner.subtracting(inner.offset(y: 1)).fill(Palette.text.opacity(0.08)) }
      .clipShape(shape)
  }
}
