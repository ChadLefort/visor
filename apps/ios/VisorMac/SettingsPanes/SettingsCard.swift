import SwiftUI

enum SettingsCard {
  static let radius = CardLook.radius
  static let inset = Space.xs
  static let sides = Space.xl
  static let rowHeight: CGFloat = 64
  static let gap: CGFloat = 28
  // oxlint-disable-next-line visor/comments -- AppKit plain table row inset
  /// AppKit's plain table already holds a row's content this far in from the row's edges.
  fileprivate static let tableInset = Space.xs
}

extension View {
  func settingsPane(trailing: CGFloat = Space.pageMargin) -> some View {
    listStyle(.plain)
      .scrollContentBackground(.hidden)
      .safeAreaPadding(.trailing, trailing)
      .safeAreaPadding(.top, Space.pageTop)
      .safeAreaPadding(.bottom, Space.pageBottom)
      .environment(\.defaultMinListRowHeight, 1)
      .focusSection()
  }

  func settingsCardHeader(first: Bool = false, open: Bool = true) -> some View {
    frame(maxWidth: .infinity, alignment: .leading)
      .padding(.horizontal, SettingsCard.sides - SettingsCard.tableInset)
      .padding(.top, Space.lg)
      .padding(.bottom, open ? 14 : Space.lg)
      .padding(.top, first ? 0 : SettingsCard.gap)
      .cardSlice(first: true, last: !open, top: first ? 0 : SettingsCard.gap)
      .selectionDisabled()
  }

  func settingsCardRow(last: Bool, chosen: Bool? = nil) -> some View {
    frame(maxWidth: .infinity, minHeight: SettingsCard.rowHeight - SettingsCard.inset, alignment: .leading)
      .padding(.horizontal, SettingsCard.sides - SettingsCard.inset)
      .settingsHighlight(chosen)
      .padding(.horizontal, SettingsCard.inset - SettingsCard.tableInset)
      .padding(.vertical, SettingsCard.inset / 2)
      .padding(.bottom, last ? SettingsCard.inset / 2 : 0)
      .cardSlice(first: false, last: last)
  }

  func settingsStackRow() -> some View {
    frame(maxWidth: .infinity, minHeight: SettingsCard.rowHeight, alignment: .leading)
      .padding(.horizontal, SettingsCard.sides)
      .cardHairline()
  }

  @ViewBuilder
  fileprivate func settingsHighlight(_ chosen: Bool?) -> some View {
    if let chosen { rowHighlight(chosen: chosen, radius: SettingsCard.radius - SettingsCard.inset) } else { self }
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
      Text(title).font(.system(size: 14.5)).foregroundStyle(Palette.text)

      if let detail {
        Text(detail).font(.system(size: 12.5)).foregroundStyle(Palette.dim).fixedSize(
          horizontal: false, vertical: true)
      }
    }
    .frame(maxWidth: .infinity, alignment: .leading)
  }
}

struct BoardSwitch: ToggleStyle {
  func makeBody(configuration: Configuration) -> some View {
    Button {
      configuration.isOn.toggle()
    } label: {
      Capsule()
        .fill(configuration.isOn ? Palette.accent : Palette.text.opacity(0.15))
        .frame(width: 40, height: 24)
        .overlay(alignment: configuration.isOn ? .trailing : .leading) {
          Circle().fill(.white).frame(width: 20, height: 20).shadow(color: .black.opacity(0.2), radius: 1, y: 1)
            .padding(2)
        }
        .contentShape(.capsule)
    }
    .buttonStyle(.plain)
    .animation(DeskMotion.enter, value: configuration.isOn)
    .accessibilityRepresentation { Toggle(isOn: configuration.$isOn) { configuration.label } }
  }
}

struct SettingsCardTitle: View {
  let title: String
  var detail: String?

  var body: some View {
    VStack(alignment: .leading, spacing: Space.xxs) {
      Text(title).font(.system(size: 17, weight: .semibold)).foregroundStyle(Palette.text)

      if let detail { Text(detail).font(.system(size: 13)).foregroundStyle(Palette.dim) }
    }
    .accessibilityAddTraits(.isHeader)
  }
}
