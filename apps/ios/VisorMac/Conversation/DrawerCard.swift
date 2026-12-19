import SwiftUI

struct DrawerCard<Content: View, Accessory: View>: View {
  let title: String
  var symbol: String?
  @ViewBuilder let accessory: Accessory
  @ViewBuilder let content: Content

  init(
    _ title: String, symbol: String? = nil, @ViewBuilder accessory: () -> Accessory,
    @ViewBuilder content: () -> Content
  ) {
    self.title = title
    self.symbol = symbol
    self.accessory = accessory()
    self.content = content()
  }

  var body: some View {
    VStack(alignment: .leading, spacing: 0) {
      HStack(spacing: Space.xs) {
        if let symbol { Image(systemName: symbol).font(.system(size: 12)).foregroundStyle(Palette.muted) }

        Text(title)
          .font(.system(size: 12, weight: .semibold))
          .tracking(0.5)
          .textCase(.uppercase)
          .foregroundStyle(Palette.muted)
          .accessibilityAddTraits(.isHeader)

        Spacer(minLength: 0)

        accessory.font(.system(size: 12)).buttonStyle(.borderless).foregroundStyle(Palette.accent)
      }
      .padding(.top, Space.md)
      .padding(.bottom, Space.xs)

      content
    }
    .font(.system(size: 13.5))
    .padding(.horizontal, 18)
    .padding(.bottom, Space.sm)
    .frame(maxWidth: .infinity, alignment: .leading)
    .boardCard()
  }
}

extension DrawerCard where Accessory == EmptyView {
  init(_ title: String, symbol: String? = nil, @ViewBuilder content: () -> Content) {
    self.init(title, symbol: symbol, accessory: { EmptyView() }, content: content)
  }
}

extension View {
  func drawerRow() -> some View {
    frame(maxWidth: .infinity, minHeight: 38, alignment: .leading).cardHairline()
  }

  func drawerCardRows() -> some View {
    padding(CardLook.radius - Space.rowRadius).frame(maxWidth: .infinity, alignment: .leading).boardCard()
  }

  func floatingPanel(radius: CGFloat = 20, fill: Color = Palette.text.opacity(0.045)) -> some View {
    let shape = RoundedRectangle(cornerRadius: radius, style: .continuous)

    return background(fill, in: shape)
      .overlay { shape.strokeBorder(Palette.text.opacity(0.10)) }
      .overlay(alignment: .top) {
        shape.strokeBorder(Palette.text.opacity(0.12)).mask(alignment: .top) { Rectangle().frame(height: 1) }
      }
      .clipShape(shape)
  }
}
