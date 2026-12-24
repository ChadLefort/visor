import SwiftUI

enum CardLook {
  static let radius = Space.cardRadius
  static let side: CGFloat = 22
  static let header = Space.xxl + Space.xl
  static let gap = Space.xl
  static var edge: Color { Palette.borderSubtle }
  static var hairline: Color { Palette.borderSubtle }
}

nonisolated enum PageCard {
  static let side = Space.md
  static let header: CGFloat = 47
}

extension View {
  func boardCard() -> some View {
    let shape = RoundedRectangle(cornerRadius: CardLook.radius, style: .continuous)

    return cardSurface(shape).clipShape(shape)
  }

  fileprivate func cardSurface(_ shape: some InsettableShape, open: Edge.Set = [], wash: Color? = nil) -> some View {
    windowSurface(WindowLayer.card, in: shape)
      .overlay { if let wash { shape.fill(wash) } }
      .overlay {
        shape.strokeBorder(CardLook.edge)
          .padding(.top, open.contains(.top) ? -1 : 0)
          .padding(.bottom, open.contains(.bottom) ? -1 : 0)
      }
  }

  func cardBand(in shape: some Shape = Rectangle()) -> some View {
    windowSurface(Palette.panelDark, in: shape)
  }

  func cardHairline(_ shown: Bool = true) -> some View {
    overlay(alignment: .top) { if shown { Rectangle().fill(CardLook.hairline).frame(height: 1) } }
  }

  func cardAction() -> some View {
    font(.system(size: 13)).buttonStyle(.plain).foregroundStyle(Palette.accent).pointerStyle(.link)
  }
}

struct RowGroup<Content: View>: View {
  let inset: CGFloat
  @ViewBuilder let content: Content

  var body: some View {
    VStack(spacing: 0) {
      Group(subviews: content) { rows in
        ForEach(rows) { row in
          if row.id != rows.first?.id {
            Rectangle().fill(CardLook.hairline).frame(height: 1).padding(.leading, inset)
              .padding(.trailing, Space.rowX)
          }

          row
        }
      }
    }
    .boardCard()
    .padding(.top, Space.headingGap)
  }
}

struct CardTitle<Icon: View>: View {
  let title: String
  var count: String?
  var tint: Color?
  let icon: Icon?

  var body: some View {
    HStack(spacing: Space.sm) {
      if let icon {
        icon.font(.system(size: 15)).foregroundStyle(Palette.muted).frame(width: 20).accessibilityHidden(true)
      }

      Text(title).font(.system(size: 15, weight: .semibold)).foregroundStyle(Palette.text).lineLimit(1)
        .accessibilityAddTraits(.isHeader)

      if let count {
        Text(count).font(.system(size: 12)).foregroundStyle(tint ?? Palette.dim).monospacedDigit().lineLimit(1)
      }
    }
  }
}

extension CardTitle where Icon == Image {
  init(_ title: String, symbol: String?, count: String? = nil, tint: Color? = nil) {
    self.init(title: title, count: count, tint: tint, icon: symbol.map { Image(systemName: $0) })
  }
}

struct HeaderButton: View {
  let title: String
  let symbol: String
  var size: CGFloat = 22
  let action: () -> Void

  var body: some View {
    Button(title, systemImage: symbol, action: action)
      .labelStyle(.iconOnly)
      .font(.system(size: 13, weight: .medium))
      .foregroundStyle(Palette.muted)
      .frame(width: size, height: size)
      .contentShape(.rect)
      .buttonStyle(HoverRowStyle(radius: 6))
      .hint(title)
  }
}

// MARK: - List slices

extension View {
  func cardList() -> some View {
    listStyle(.inset)
      .scrollContentBackground(.hidden)
      .environment(\.defaultMinListRowHeight, 1)
      .scrollEdgeFades()
      .listSelectionHidden()
  }

  func cardPageRow() -> some View {
    frame(maxWidth: .infinity, alignment: .leading)
      .pageListRowInset()
      .listRowInsets(CardSlice.flush)
      .listRowSeparator(.hidden)
      .listRowBackground(Color.clear)
      .selectionDisabled()
  }

  func cardHeader(open: Bool, wash: Color? = nil) -> some View {
    padding(.horizontal, CardLook.side)
      .frame(maxWidth: .infinity, minHeight: CardLook.header, alignment: .leading)
      .padding(.top, CardLook.gap)
      .pageListRowInset()
      .listRowInsets(CardSlice.flush)
      .listRowSeparator(.hidden)
      .listSectionSeparator(.hidden)
      .listRowBackground(CardSlice(first: true, last: !open, top: CardLook.gap, wash: wash))
      .selectionDisabled()
  }

  func cardRow(first: Bool = false, last: Bool, chosen: Bool? = nil, hairline: Bool = true) -> some View {
    frame(maxWidth: .infinity, alignment: .leading)
      .padding(.horizontal, CardLook.side)
      .highlighted(chosen, first: first, last: last)
      .padding(.top, first ? CardLook.gap : 0)
      .pageListRowInset()
      .listRowInsets(CardSlice.flush)
      .listRowSeparator(.hidden)
      .listSectionSeparator(.hidden)
      .listRowBackground(CardSlice(first: first, last: last, hairline: hairline, top: first ? CardLook.gap : 0))
  }

  func cardHeading() -> some View {
    padding(.horizontal, PageCard.side)
      .frame(maxWidth: .infinity, minHeight: PageCard.header, alignment: .leading)
      .pageListRowInset()
      .listRowInsets(CardSlice.flush)
      .listRowSeparator(.hidden)
      .listRowBackground(CardSlice(first: true, last: false, band: true))
      .selectionDisabled()
  }

  func cardRowSurface() -> some View {
    frame(maxWidth: .infinity, alignment: .leading)
      .padding(.horizontal, PageCard.side)
      .padding(.vertical, Space.sm)
      .contentShape(.rect)
  }

  func pageCardRow(
    chosen: Bool = false, focused: Bool? = nil, hairline: Bool = true, first: Bool = false, last: Bool = false
  ) -> some View {
    let shape = CardSlice.shape(first: first, last: last)

    return rowHighlight(chosen: chosen, focused: focused, in: shape)
      .clipShape(shape)
      .pageListRowInset()
      .listRowInsets(CardSlice.flush)
      .listRowSeparator(.hidden)
      .listRowBackground(CardSlice(first: first, last: last, hairline: hairline))
  }

  @ViewBuilder
  fileprivate func highlighted(_ chosen: Bool?, first: Bool, last: Bool) -> some View {
    if let chosen {
      let shape = CardSlice.shape(first: first, last: last)

      rowHighlight(chosen: chosen, in: shape).clipShape(shape)
    } else {
      self
    }
  }
}

struct CardSlice: View {
  // oxlint-disable-next-line visor/comments -- AppKit indents inset List rows by its own margin
  /// AppKit indents an inset List's rows by its own margin on top of their insets; `flush` takes it back so the card
  /// and its row highlights reach the card edges.
  static let flush = EdgeInsets(top: 0, leading: -listMargin, bottom: 0, trailing: -listMargin)
  private static let listMargin: CGFloat = 16

  static func shape(first: Bool, last: Bool) -> UnevenRoundedRectangle {
    let radius = CardLook.radius

    return UnevenRoundedRectangle(
      topLeadingRadius: first ? radius : 0, bottomLeadingRadius: last ? radius : 0,
      bottomTrailingRadius: last ? radius : 0, topTrailingRadius: first ? radius : 0, style: .continuous)
  }

  let first: Bool
  let last: Bool
  var hairline = true
  var top: CGFloat = 0
  var band = false
  var wash: Color?

  var body: some View {
    let shape = Self.shape(first: first, last: last)
    let open: Edge.Set = [first ? [] : .top, last ? [] : .bottom]

    Color.clear
      .background { if band { Color.clear.cardBand(in: shape) } }
      .cardSurface(shape, open: open, wash: wash)
      .cardHairline(!first && hairline)
      .clipped()
      .padding(.top, top)
      .pageListRowInset()
  }
}

// MARK: - Page cards on a stack

struct BoardCard<Link: View, Content: View>: View {
  let symbol: String?
  let title: String
  var note: String?
  var chip: StageChip?
  @ViewBuilder let link: Link
  @ViewBuilder let content: Content
  @Environment(\.asideSections) private var section

  var body: some View {
    if section {
      VStack(alignment: .leading, spacing: Space.xs) {
        heading.frame(minHeight: 36)
        content
      }
      .frame(maxWidth: .infinity, alignment: .topLeading)
    } else {
      VStack(alignment: .leading, spacing: 0) {
        heading
          .padding(.horizontal, PageCard.side)
          .padding(.vertical, Space.sm)
          .frame(minHeight: PageCard.header)
          .cardBand()

        content
      }
      .frame(maxWidth: .infinity, alignment: .topLeading)
      .boardCard()
    }
  }

  private var heading: some View {
    HStack(spacing: Space.xs) {
      if let symbol, !section {
        Image(systemName: symbol).font(.system(size: 13)).foregroundStyle(Palette.muted).frame(width: 16)
          .accessibilityHidden(true)
      }

      Group {
        if section {
          Text(title).font(.system(size: 14, weight: .semibold)).foregroundStyle(Palette.muted)
        } else {
          Text(title).font(.system(size: 14, weight: .semibold)).foregroundStyle(Palette.text)
        }
      }
      .lineLimit(1)
      .accessibilityAddTraits(.isHeader)

      chip

      if let note {
        if note.allSatisfy({ $0.isNumber || $0 == "/" }) {
          if !section { CountBubble(note: note) }
        } else {
          Text(note).font(.system(size: 12)).foregroundStyle(Palette.dim).lineLimit(1)
        }
      }

      Spacer(minLength: Space.xs)
      link.cardAction()
    }
  }
}

extension BoardCard where Link == EmptyView {
  init(symbol: String?, title: String, note: String? = nil, @ViewBuilder content: () -> Content) {
    self.init(symbol: symbol, title: title, note: note, chip: nil, link: { EmptyView() }, content: content)
  }
}

struct BoardCardGhostRows: View {
  var label: String?
  var count = 3
  var wave = 0

  var body: some View {
    ForEach(wave..<wave + count, id: \.self) { index in
      VStack(alignment: .leading, spacing: 4) {
        Text(GhostSamples.line(index)).font(.system(size: 14))
        Text(GhostSamples.line(index + 3)).font(.system(size: 12.5))
      }
      .lineLimit(1)
      .ghost(index, label: index == wave ? label : nil)
      .boardCardRow()
    }
  }
}

extension View {
  func cardBlock() -> some View {
    modifier(StackCardRow(minHeight: 0, vertical: Space.md))
  }

  func boardCardRow(minHeight: CGFloat = 49) -> some View {
    modifier(StackCardRow(minHeight: minHeight, vertical: Space.sm))
  }
}

private struct StackCardRow: ViewModifier {
  let minHeight: CGFloat
  let vertical: CGFloat
  @Environment(\.asideSections) private var section

  func body(content: Content) -> some View {
    if section {
      content.padding(.vertical, Space.xxs).frame(
        maxWidth: .infinity, minHeight: min(minHeight, 36), alignment: .leading)
    } else {
      content
        .padding(.horizontal, PageCard.side)
        .padding(.vertical, vertical)
        .frame(maxWidth: .infinity, minHeight: minHeight, alignment: .leading)
        .cardHairline()
    }
  }
}
