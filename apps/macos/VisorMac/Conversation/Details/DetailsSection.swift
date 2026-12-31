import SwiftUI

struct DetailsSection<Content: View, Accessory: View>: View {
  let title: String
  var count: Int?
  var ruled: Bool
  @ViewBuilder let accessory: Accessory
  @ViewBuilder let content: Content
  @State private var open: Bool

  init(
    _ title: String, count: Int? = nil, open: Bool = true, ruled: Bool = true,
    @ViewBuilder accessory: () -> Accessory,
    @ViewBuilder content: () -> Content
  ) {
    self.title = title
    self.count = count
    self.ruled = ruled
    self.accessory = accessory()
    self.content = content()
    _open = State(initialValue: open)
  }

  var body: some View {
    VStack(alignment: .leading, spacing: 0) {
      if ruled { DeskDivider().padding(.top, Space.xs) }

      HStack(spacing: Space.xs) {
        Button {
          DeskMotion.panel { open.toggle() }
        } label: {
          SidebarSectionLabel(title, count: count, open: open)
            .frame(maxWidth: .infinity, alignment: .leading)
            .contentShape(.rect)
        }
        .buttonStyle(.plain)
        .accessibilityAddTraits(.isHeader)
        .accessibilityValue(open ? "Expanded" : "Collapsed")

        accessory.font(.desk(.caption)).foregroundStyle(Palette.muted)
      }
      .padding(.top, Space.sm)
      .padding(.bottom, Space.xs)
      .frame(minHeight: 36)

      if open { content.padding(.bottom, Space.sm) }
    }
    .font(.desk(.row))
    .frame(maxWidth: .infinity, alignment: .leading)
  }
}

extension DetailsSection where Accessory == EmptyView {
  init(
    _ title: String, count: Int? = nil, open: Bool = true, ruled: Bool = true,
    @ViewBuilder content: () -> Content
  ) {
    self.init(
      title, count: count, open: open, ruled: ruled, accessory: { EmptyView() }, content: content)
  }
}
