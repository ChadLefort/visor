import SwiftUI

struct SettingsHeading: Equatable {
  let title: String
  let notice: String?
}

extension EnvironmentValues {
  @Entry var settingsHeading: SettingsHeading?
}

struct SettingsHeadingView: View {
  let heading: SettingsHeading

  var body: some View {
    VStack(alignment: .leading, spacing: Space.md) {
      Text(heading.title)
        .font(.system(size: 28, weight: .semibold))
        .foregroundStyle(Palette.text)
        .accessibilityAddTraits(.isHeader)
        .frame(maxWidth: .infinity, alignment: .leading)

      if let notice = heading.notice {
        Text(notice)
          .font(.system(size: 12))
          .foregroundStyle(Palette.muted)
          .frame(maxWidth: .infinity, alignment: .leading)
          .padding(.horizontal, Space.panelPadding)
          .padding(.vertical, Space.sm)
          .background(Palette.yellow.opacity(0.08), in: .rect(cornerRadius: Space.rowRadius))
      }
    }
    .padding(.top, Space.md)
  }
}

struct SettingsHeadingRow: View {
  @Environment(\.settingsHeading) private var heading

  var body: some View {
    if let heading {
      SettingsHeadingView(heading: heading)
        .padding(.horizontal, -SettingsCard.tableInset)
        .padding(.bottom, SettingsCard.gap)
        .pageListRowInset()
        .listRowInsets(EdgeInsets())
        .listRowSeparator(.hidden)
        .listRowBackground(Color.clear)
        .selectionDisabled()
    }
  }
}

struct SettingsHeadingAbove: ViewModifier {
  @Environment(\.settingsHeading) private var heading
  @Environment(\.pageColumnSpec) private var column

  func body(content: Content) -> some View {
    VStack(alignment: .leading, spacing: 0) {
      if let heading {
        SettingsHeadingView(heading: heading)
          .padding(.bottom, Space.lg)
          .pageColumnWidth(column.width, side: column.side)
      }

      content.environment(\.settingsHeading, nil)
    }
  }
}

struct SettingsPane: ViewModifier {
  @Environment(\.settingsHeading) private var heading
  @Environment(\.pageColumnSpec) private var column

  func body(content: Content) -> some View {
    content
      .listStyle(.plain)
      .scrollContentBackground(.hidden)
      .pageListColumn(width: column.width, side: column.side)
      .contentMargins(.top, heading == nil ? Space.pageTop : 0, for: .scrollContent)
      .contentMargins(.bottom, Space.pageBottom, for: .scrollContent)
      // oxlint-disable-next-line visor/comments -- AppKit table row estimate
      // List hands this minimum to its NSTableView as the estimated row height; a tiny one makes the table take every
      // row as on screen, so a long page builds and measures all of its rows before it draws.
      .environment(\.defaultMinListRowHeight, SettingsCard.rowHeight)
      .edgeFades()
      .listSelectionHidden()
      .focusSection()
  }
}
