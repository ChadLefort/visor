#if os(macOS)
  import SwiftUI

  struct SidebarDivider: View {
    var body: some View {
      Rectangle().fill(Palette.text.opacity(0.08)).frame(height: 1)
    }
  }

  struct SidebarCountPill: View {
    let count: Int

    var body: some View {
      Text(count, format: .number)
        .font(.mono(12, weight: .medium))
        .contentTransition(.numericText(value: Double(count)))
        .animation(DeskMotion.enter, value: count)
        .foregroundStyle(Palette.muted)
        .padding(.horizontal, 6)
        .frame(minHeight: 19)
        .background(Palette.text.opacity(0.08), in: .capsule)
    }
  }

  struct SidebarSectionLabel<Icon: View>: View {
    let title: String
    var count: Int?
    var open: Bool?
    var accent = false
    @ViewBuilder let icon: Icon

    init(
      _ title: String, count: Int? = nil, open: Bool? = nil, accent: Bool = false,
      @ViewBuilder icon: () -> Icon
    ) {
      self.title = title
      self.count = count
      self.open = open
      self.accent = accent
      self.icon = icon()
    }

    var body: some View {
      HStack(spacing: Space.xs) {
        if let open {
          Image(systemName: "chevron.right")
            .font(.system(size: 10.5, weight: .semibold))
            .foregroundStyle(accent ? Palette.accent : Palette.muted)
            .rotationEffect(.degrees(open ? 90 : 0))
            .animation(DeskMotion.hover, value: open)
            .frame(width: 14)
        }

        icon

        Text(title)
          .font(.system(size: 14, weight: .semibold))
          .foregroundStyle(accent ? Palette.accent : Palette.muted)
          .lineLimit(1)

        if let count { SidebarCountPill(count: count) }
      }
    }
  }

  extension SidebarSectionLabel where Icon == EmptyView {
    init(_ title: String, count: Int? = nil, open: Bool? = nil, accent: Bool = false) {
      self.init(title, count: count, open: open, accent: accent) { EmptyView() }
    }
  }

  struct SidebarSectionHeader<Accessory: View>: View {
    let title: String
    var count: Int?
    var ruled = false
    @ViewBuilder let accessory: Accessory

    init(
      _ title: String, count: Int? = nil, ruled: Bool = false,
      @ViewBuilder accessory: () -> Accessory
    ) {
      self.title = title
      self.count = count
      self.ruled = ruled
      self.accessory = accessory()
    }

    var body: some View {
      VStack(alignment: .leading, spacing: Space.sm) {
        if ruled { SidebarDivider() }

        HStack(spacing: Space.xs) {
          SidebarSectionLabel(title, count: count).accessibilityAddTraits(.isHeader)
          Spacer(minLength: Space.xs)
          accessory
        }
      }
      .padding(.top, Space.sm)
      .padding(.bottom, Space.xs)
    }
  }

  extension SidebarSectionHeader where Accessory == EmptyView {
    init(_ title: String, count: Int? = nil, ruled: Bool = false) {
      self.init(title, count: count, ruled: ruled) { EmptyView() }
    }
  }
#endif
