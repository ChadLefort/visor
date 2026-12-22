import SwiftUI
import VisorKit

struct DetailPage<Heading: View, Main: View, Aside: View>: View {
  @ViewBuilder let heading: Heading
  @ViewBuilder let main: Main
  @ViewBuilder let aside: Aside
  @State private var pane: CGFloat = 0

  static var asideWidth: CGFloat { 300 }

  private var sideBySide: Bool { pane - 2 * Space.lg >= Self.asideWidth + Space.xl + DeskColumns.main }

  var body: some View {
    ScrollView {
      VStack(alignment: .leading, spacing: DesktopPage.gap) {
        heading

        if sideBySide {
          HStack(alignment: .top, spacing: Space.xl) {
            VStack(alignment: .leading, spacing: Space.md) { main }.frame(maxWidth: .infinity)
            asideColumn.frame(width: Self.asideWidth)
          }
        } else {
          asideColumn
            .padding(.horizontal, PageCard.side)
            .padding(.top, Space.sm)
            .boardCard()
          VStack(alignment: .leading, spacing: Space.md) { main }
        }
      }
      .detailColumn()
    }
    .scrollEdgeFades()
    .onGeometryChange(for: CGFloat.self) {
      $0.size.width
    } action: {
      pane = $0
    }
  }

  private var asideColumn: some View {
    VStack(alignment: .leading, spacing: 0) {
      Group(subviews: aside) { sections in
        ForEach(sections) { section in
          if section.id != sections.first?.id {
            Rectangle().fill(CardLook.hairline).frame(height: 1).padding(.bottom, DesktopPage.gap)
          }

          section.padding(.bottom, Space.lg)
        }
      }
    }
    .focusSection()
    .environment(\.asideSections, true)
  }
}

extension View {
  func detailColumn(bottom: CGFloat = DesktopPage.bottom) -> some View {
    modifier(DetailColumn(bottom: bottom))
  }
}

private struct DetailColumn: ViewModifier {
  let bottom: CGFloat
  @Environment(\.desktopLayout) private var desktopLayout

  func body(content: Content) -> some View {
    content
      .frame(maxWidth: desktopLayout.pageWide, alignment: .topLeading)
      .padding(.horizontal, Space.lg)
      .padding(.top, DesktopPage.top)
      .padding(.bottom, bottom)
      .frame(maxWidth: .infinity)
  }
}

struct DetailHeading<Facts: View, Actions: View>: View {
  var reference: String?
  let title: String
  var stackActions = false
  @ViewBuilder let facts: Facts
  @ViewBuilder let actions: Actions

  var body: some View {
    Group {
      if stackActions {
        VStack(alignment: .leading, spacing: Space.sm) {
          heading
          actionRow.padding(.leading, -ToolbarButtonStyle.itemGap)
        }
      } else {
        HStack(alignment: .top, spacing: Space.md) {
          heading.frame(maxWidth: .infinity, alignment: .leading)
          actionRow.padding(.trailing, -ToolbarButtonStyle.itemGap)
        }
      }
    }
    .font(.system(size: 28, weight: .medium))
    .textSelection(.enabled)
    .accessibilityElement(children: .contain)
  }

  private var heading: some View {
    VStack(alignment: .leading, spacing: Space.sm) {
      Text("\(reference.map { Text("\($0) ").foregroundStyle(Palette.dim) } ?? Text(""))\(title)")
        .foregroundStyle(Palette.text)
        .fixedSize(horizontal: false, vertical: true)
        .accessibilityAddTraits(.isHeader)

      WrappingRow(spacing: Space.sm, centered: true) { facts }
        .font(.system(size: 14))
        .foregroundStyle(Palette.muted)
        .frame(minHeight: 30, alignment: .leading)
        .fixedSize(horizontal: false, vertical: true)
    }
  }

  private var actionRow: some View {
    HStack(spacing: 0) { actions }
      .font(.system(size: 13.5))
      .textSelection(.disabled)
      .fixedSize()
  }
}

struct PageCrumbs: View {
  let root: String
  let open: () -> Void
  var middle: Text?
  let current: Text

  var body: some View {
    HStack(spacing: Space.xs) {
      Button(root, action: open).buttonStyle(.plain).pointerStyle(.link)

      if let middle {
        Text("/").accessibilityHidden(true)
        middle
      }

      Text("/").accessibilityHidden(true)
      current.foregroundStyle(Palette.text)
    }
    .font(.system(size: 14))
    .foregroundStyle(Palette.muted)
    .lineLimit(1)
    .accessibilityElement(children: .contain)
    .accessibilityLabel("Breadcrumbs")
  }
}

extension DetailHeading where Actions == EmptyView {
  init(reference: String? = nil, title: String, @ViewBuilder facts: () -> Facts) {
    self.init(reference: reference, title: title, facts: facts, actions: { EmptyView() })
  }
}

extension Date {
  var compactAgo: String { formatted(.relative(presentation: .named, unitsStyle: .abbreviated)) }
}

struct FeedAuthor: View {
  let name: String
  let photo: String?
  let source: AvatarSource
  let action: String
  var at: Date?

  var body: some View {
    PersonPhoto(name: name, photo: photo, source: source, size: 24)
    Text(name).font(.system(size: 14, weight: .bold)).foregroundStyle(Palette.text)
    Text(action).foregroundStyle(Palette.muted)
    Spacer(minLength: Space.xs)

    if let at {
      Text(at.compactAgo).foregroundStyle(Palette.dim)
    }
  }
}

struct FeedCard<Heading: View, Content: View>: View {
  private static var header: CGFloat { 49 }

  var accent = false
  @ViewBuilder let heading: Heading
  @ViewBuilder let content: Content

  var body: some View {
    VStack(alignment: .leading, spacing: 0) {
      HStack(spacing: Space.xs) { heading }
        .font(.system(size: 14))
        .padding(.horizontal, PageCard.side)
        .frame(maxWidth: .infinity, minHeight: Self.header, alignment: .leading)
        .cardBand()

      content.frame(maxWidth: .infinity, alignment: .leading).cardHairline()
    }
    .frame(maxWidth: .infinity, alignment: .topLeading)
    .boardCard()
    .overlay {
      if accent {
        RoundedRectangle(cornerRadius: CardLook.radius, style: .continuous).strokeBorder(Palette.accent.opacity(0.5))
      }
    }
  }
}
