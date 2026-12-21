import SwiftUI

struct DetailsSection<Content: View, Accessory: View>: View {
  let title: String
  var symbol: String?
  var count: Int?
  var ruled: Bool
  @ViewBuilder let accessory: Accessory
  @ViewBuilder let content: Content
  @State private var open: Bool

  init(
    _ title: String, symbol: String? = nil, count: Int? = nil, open: Bool = true, ruled: Bool = true,
    @ViewBuilder accessory: () -> Accessory,
    @ViewBuilder content: () -> Content
  ) {
    self.title = title
    self.symbol = symbol
    self.count = count
    self.ruled = ruled
    self.accessory = accessory()
    self.content = content()
    _open = State(initialValue: open)
  }

  var body: some View {
    VStack(alignment: .leading, spacing: 0) {
      if ruled { SidebarDivider().padding(.top, Space.xs) }

      Button {
        DeskMotion.panel { open.toggle() }
      } label: {
        HStack(spacing: Space.xs) {
          SidebarSectionLabel(title, count: count, open: open)

          Spacer(minLength: Space.xs)

          accessory.font(.system(size: 12)).foregroundStyle(Palette.muted)
        }
        .padding(.top, Space.sm)
        .padding(.bottom, Space.xs)
        .frame(minHeight: 36)
        .contentShape(.rect)
      }
      .buttonStyle(.plain)
      .accessibilityAddTraits(.isHeader)
      .accessibilityValue(open ? "Expanded" : "Collapsed")

      if open { content.padding(.bottom, Space.sm) }
    }
    .font(.system(size: 13.5))
    .frame(maxWidth: .infinity, alignment: .leading)
  }
}

extension DetailsSection where Accessory == EmptyView {
  init(
    _ title: String, symbol: String? = nil, count: Int? = nil, open: Bool = true, ruled: Bool = true,
    @ViewBuilder content: () -> Content
  ) {
    self.init(
      title, symbol: symbol, count: count, open: open, ruled: ruled, accessory: { EmptyView() }, content: content)
  }
}
