import SwiftUI
import VisorKit

struct DetailPage<Heading: View, Main: View, Aside: View>: View {
  var refresh: (@MainActor () async -> Void)?
  @ViewBuilder let heading: Heading
  @ViewBuilder let main: Main
  @ViewBuilder let aside: Aside

  var body: some View {
    PageScroll(refresh: refresh) {
      VStack(alignment: .leading, spacing: DesktopPage.gap) {
        heading

        DetailColumns {
          VStack(alignment: .leading, spacing: Space.md) { main }.frame(maxWidth: .infinity)
          Color.clear.boardCard()
          asideColumn
        }
      }
      .detailColumn()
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

private struct DetailColumns: PlainLayout {
  nonisolated private static let aside: CGFloat = 300

  private struct Frames {
    let main: CGRect
    let card: CGRect
    let aside: CGRect
  }

  func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
    let width = proposal.width ?? DeskColumns.main
    let frames = frames(subviews, width: width)

    return CGSize(width: width, height: max(frames.main.maxY, frames.card.maxY, frames.aside.maxY))
  }

  func placeSubviews(in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) {
    let frames = frames(subviews, width: bounds.width)

    subviews[0].place(frames.main, in: bounds)
    subviews[1].place(frames.card, in: bounds, height: frames.card.height)
    subviews[2].place(frames.aside, in: bounds)
  }

  private func frames(_ subviews: Subviews, width: CGFloat) -> Frames {
    let (main, aside) = (subviews[0], subviews[2])
    let beside = width - Self.aside - Space.xl

    if beside >= DeskColumns.main {
      return Frames(
        main: CGRect(x: 0, y: 0, width: beside, height: main.height(at: beside)), card: .zero,
        aside: CGRect(x: width - Self.aside, y: 0, width: Self.aside, height: aside.height(at: Self.aside)))
    }

    let inner = max(width - 2 * PageCard.side, 0)
    let asideFrame = CGRect(x: PageCard.side, y: Space.sm, width: inner, height: aside.height(at: inner))

    return Frames(
      main: CGRect(x: 0, y: asideFrame.maxY + DesktopPage.gap, width: width, height: main.height(at: width)),
      card: CGRect(x: 0, y: 0, width: width, height: asideFrame.maxY), aside: asideFrame)
  }
}

extension LayoutSubview {
  nonisolated func place(_ frame: CGRect, in bounds: CGRect, height: CGFloat? = nil) {
    place(
      at: CGPoint(x: bounds.minX + frame.minX, y: bounds.minY + frame.minY),
      proposal: ProposedViewSize(width: frame.width, height: height))
  }

  nonisolated func height(at width: CGFloat) -> CGFloat {
    sizeThatFits(ProposedViewSize(width: width, height: nil)).height
  }
}

extension View {
  func detailColumn(bottom: CGFloat = DesktopPage.bottom, full: Bool = false) -> some View {
    modifier(DetailColumn(bottom: bottom, full: full))
  }
}

private struct DetailColumn: ViewModifier {
  let bottom: CGFloat
  let full: Bool
  @Environment(\.desktopLayout) private var desktopLayout

  func body(content: Content) -> some View {
    content
      .frame(maxWidth: full ? .infinity : desktopLayout.pageWide, alignment: .topLeading)
      .padding(.horizontal, full ? 0 : Space.lg)
      .padding(.top, full ? 0 : DesktopPage.top)
      .padding(.bottom, full ? 0 : bottom)
      .frame(maxWidth: .infinity)
  }
}

struct DetailHeading<Facts: View, Actions: View>: View {
  var reference: String?
  let title: String
  var stacksUnder: CGFloat = 0
  @ViewBuilder let facts: Facts
  @ViewBuilder let actions: Actions

  var body: some View {
    HeadingWithActions(stacksUnder: stacksUnder) {
      heading
      actionRow
    }
    .font(.desk(.hero, weight: .medium))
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
        .font(.desk(.row))
        .foregroundStyle(Palette.muted)
        .frame(minHeight: 30, alignment: .leading)
        .fixedSize(horizontal: false, vertical: true)
    }
  }

  private var actionRow: some View {
    HStack(spacing: 0) { actions }
      .font(.desk(.row))
      .textSelection(.disabled)
      .fixedSize()
  }
}

private struct HeadingWithActions: PlainLayout {
  let stacksUnder: CGFloat

  func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
    let width = proposal.width ?? DeskColumns.main
    let (heading, actions) = frames(subviews, width: width)

    return CGSize(width: width, height: max(heading.maxY, actions.maxY))
  }

  func placeSubviews(in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) {
    let (heading, actions) = frames(subviews, width: bounds.width)

    subviews[0].place(heading, in: bounds)
    subviews[1].place(actions, in: bounds)
  }

  private func frames(_ subviews: Subviews, width: CGFloat) -> (heading: CGRect, actions: CGRect) {
    let actions = subviews[1].sizeThatFits(.unspecified)

    if width < stacksUnder {
      let heading = CGRect(x: 0, y: 0, width: width, height: subviews[0].height(at: width))
      let corner = CGPoint(x: -ToolbarButtonStyle.itemGap, y: heading.maxY + Space.sm)

      return (heading, CGRect(origin: corner, size: actions))
    }

    let room = max(width - max(actions.width - ToolbarButtonStyle.itemGap, 0) - Space.md, 0)
    let corner = CGPoint(x: room + Space.md, y: 0)

    return (
      CGRect(x: 0, y: 0, width: room, height: subviews[0].height(at: room)), CGRect(origin: corner, size: actions)
    )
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
    .font(.desk(.row))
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
    Text(name).font(.desk(.row, weight: .bold)).foregroundStyle(Palette.text)
    Text(action).foregroundStyle(Palette.muted)
    Spacer(minLength: Space.xs)

    if let at {
      Text(at.compactAgo).foregroundStyle(Palette.dim)
    }
  }
}

struct FeedCardGhost: View {
  let action: String
  let wave: Int
  var label: String?

  var body: some View {
    FeedCard {
      HStack(spacing: Space.xs) {
        FeedAuthor(name: "Someone", photo: nil, source: .github, action: action, at: .now)
      }
      .ghost(wave, label: label)
    } content: {
      VStack(alignment: .leading, spacing: Space.xs) {
        Text(GhostSamples.line(wave) + " " + GhostSamples.line(wave + 2))
        Text(GhostSamples.line(wave + 3))
      }
      .font(.desk(.reading))
      .lineLimit(1)
      .ghost(wave + 1)
      .padding(.horizontal, PageCard.side)
      .padding(.vertical, Space.md)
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
        .font(.desk(.row))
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
