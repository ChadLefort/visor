import SwiftUI

struct DetailsSection<Content: View, Accessory: View>: View {
  let title: String
  var symbol: String?
  @ViewBuilder let accessory: Accessory
  @ViewBuilder let content: Content
  @State private var open: Bool

  init(
    _ title: String, symbol: String? = nil, open: Bool = true, @ViewBuilder accessory: () -> Accessory,
    @ViewBuilder content: () -> Content
  ) {
    self.title = title
    self.symbol = symbol
    self.accessory = accessory()
    self.content = content()
    _open = State(initialValue: open)
  }

  var body: some View {
    VStack(alignment: .leading, spacing: 0) {
      Button {
        DeskMotion.panel { open.toggle() }
      } label: {
        HStack(spacing: Space.xs) {
          if let symbol {
            Image(systemName: symbol).font(.system(size: 14)).foregroundStyle(Palette.muted).frame(width: 18)
          }

          Text(title).font(.system(size: 14, weight: .medium)).foregroundStyle(open ? Palette.text : Palette.muted)

          Spacer(minLength: Space.xs)

          accessory.font(.system(size: 12)).foregroundStyle(Palette.muted)

          Image(systemName: "chevron.right")
            .font(.system(size: 11, weight: .semibold))
            .foregroundStyle(Palette.muted)
            .rotationEffect(.degrees(open ? 90 : 0))
        }
        .frame(minHeight: 44)
        .contentShape(.rect)
      }
      .buttonStyle(.plain)
      .accessibilityAddTraits(.isHeader)
      .accessibilityValue(open ? "Expanded" : "Collapsed")

      if open { content.padding(.bottom, Space.sm) }
    }
    .font(.system(size: 14))
    .padding(.horizontal, Space.xxs)
    .frame(maxWidth: .infinity, alignment: .leading)
    .cardHairline()
  }
}

extension DetailsSection where Accessory == EmptyView {
  init(_ title: String, symbol: String? = nil, open: Bool = true, @ViewBuilder content: () -> Content) {
    self.init(title, symbol: symbol, open: open, accessory: { EmptyView() }, content: content)
  }
}

struct DetailsCount: View {
  let count: Int

  var body: some View {
    Text("\(count)")
      .font(.system(size: 12, weight: .medium))
      .foregroundStyle(Palette.muted)
      .padding(.horizontal, 6)
      .frame(minWidth: 19, minHeight: 19)
      .background(Palette.text.opacity(0.08), in: .capsule)
  }
}
