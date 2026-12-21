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
          VStack(alignment: .leading, spacing: Space.md) { main }
          asideColumn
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
    VStack(alignment: .leading, spacing: DesktopPage.gap) { aside }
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
        .accessibilityAddTraits(.isHeader)

      FactsFlow(spacing: Space.sm) { facts }
        .font(.system(size: 14))
        .foregroundStyle(Palette.muted)
        .frame(minHeight: 30, alignment: .leading)
    }
  }

  private var actionRow: some View {
    HStack(spacing: 0) { actions }
      .font(.system(size: 13.5))
      .textSelection(.disabled)
      .fixedSize()
  }
}

private struct FactsFlow: Layout {
  var spacing: CGFloat

  func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
    let frames = place(subviews, width: proposal.width ?? .infinity)

    return CGSize(width: frames.map(\.maxX).max() ?? 0, height: frames.map(\.maxY).max() ?? 0)
  }

  func placeSubviews(in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) {
    for (subview, frame) in zip(subviews, place(subviews, width: bounds.width)) {
      subview.place(
        at: CGPoint(x: bounds.minX + frame.minX, y: bounds.minY + frame.minY), proposal: ProposedViewSize(frame.size))
    }
  }

  private func place(_ subviews: Subviews, width: CGFloat) -> [CGRect] {
    var frames: [CGRect] = []
    var origin = CGPoint.zero
    var line: CGFloat = 0

    for subview in subviews {
      let size = subview.sizeThatFits(ProposedViewSize(width: width, height: nil))

      if origin.x > 0, origin.x + size.width > width {
        origin = CGPoint(x: 0, y: origin.y + line + spacing)
        line = 0
      }

      frames.append(CGRect(origin: origin, size: size))
      origin.x += size.width + spacing
      line = max(line, size.height)
    }

    return frames.map { frame in
      let row = frames.filter { $0.minY == frame.minY }
      let height = row.map(\.height).max() ?? frame.height

      return frame.offsetBy(dx: 0, dy: (height - frame.height) / 2)
    }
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
