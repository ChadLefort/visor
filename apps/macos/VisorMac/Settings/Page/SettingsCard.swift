import SwiftUI

enum SettingsCard {
  static let sides = Space.xl
  static let rowHeight: CGFloat = 64
  static let gap: CGFloat = 28
  // oxlint-disable-next-line visor/comments -- AppKit plain table row inset
  /// AppKit's plain table already holds a row's content this far in from the row's edges.
  static let tableInset = Space.xs
}

extension View {
  func settingsPane() -> some View { modifier(SettingsPane()) }

  func settingsCardHeader(first: Bool = false, open: Bool = true) -> some View {
    frame(maxWidth: .infinity, alignment: .leading)
      .padding(.horizontal, SettingsCard.sides - SettingsCard.tableInset)
      .padding(.top, Space.lg)
      .padding(.bottom, open ? 14 : Space.lg)
      .padding(.top, first ? 0 : SettingsCard.gap)
      .pageListRowInset()
      .cardSlice(first: true, last: !open, top: first ? 0 : SettingsCard.gap)
      .selectionDisabled()
  }

  func settingsCardRow(last: Bool, chosen: Bool? = nil) -> some View {
    frame(maxWidth: .infinity, minHeight: SettingsCard.rowHeight, alignment: .leading)
      .padding(.horizontal, SettingsCard.sides)
      .settingsHighlight(chosen, last: last)
      .padding(.horizontal, -SettingsCard.tableInset)
      .pageListRowInset()
      .cardSlice(first: false, last: last)
  }

  @ViewBuilder
  fileprivate func settingsHighlight(_ chosen: Bool?, last: Bool) -> some View {
    if let chosen {
      let shape = CardSlice.shape(first: false, last: last)

      rowHighlight(chosen: chosen, in: shape).clipShape(shape)
    } else {
      self
    }
  }

  fileprivate func cardSlice(first: Bool, last: Bool, top: CGFloat = 0) -> some View {
    listRowInsets(EdgeInsets())
      .listRowSeparator(.hidden)
      .listSectionSeparator(.hidden)
      .listRowBackground(CardSlice(first: first, last: last, top: top))
  }
}

struct SettingsLabel: View {
  let title: String
  var detail: String?

  var body: some View {
    VStack(alignment: .leading, spacing: 3) {
      Text(title).font(.desk(.row)).foregroundStyle(Palette.text)

      if let detail {
        Text(detail).font(.desk(.caption)).foregroundStyle(Palette.dim).fixedSize(
          horizontal: false, vertical: true)
      }
    }
    .frame(maxWidth: .infinity, alignment: .leading)
  }
}

struct SettingsCardTitle: View {
  let title: String
  var detail: String?

  var body: some View {
    VStack(alignment: .leading, spacing: Space.xxs) {
      Text(title).font(.desk(.cardTitle, weight: .semibold)).foregroundStyle(Palette.text)

      if let detail { Text(detail).font(.desk(.body)).foregroundStyle(Palette.dim) }
    }
    .accessibilityAddTraits(.isHeader)
  }
}
