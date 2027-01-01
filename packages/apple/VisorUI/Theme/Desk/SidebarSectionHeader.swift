#if os(macOS)
  import SwiftUI

  struct SidebarCount: View {
    let count: Int

    var body: some View {
      Text(count, format: .number)
        .font(.mono(.note, weight: .medium))
        .contentTransition(.numericText(value: Double(count)))
        .animation(DeskMotion.enter, value: count)
        .foregroundStyle(Palette.dim)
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
        icon

        Text(title)
          .font(.desk(.body, weight: .semibold))
          .foregroundStyle(accent ? Palette.accent : Palette.muted)
          .lineLimit(1)

        if let count { SidebarCount(count: count) }

        if let open {
          FoldChevron(open: open)
            .foregroundStyle(accent ? Palette.accent : Palette.dim)
            .animation(DeskMotion.hover, value: open)
        }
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
        if ruled { DeskDivider() }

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
