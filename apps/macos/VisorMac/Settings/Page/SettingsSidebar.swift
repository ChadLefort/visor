import SwiftUI
import VisorKit

struct SettingsSidebar: View {
  @Environment(AppModel.self) private var app
  @Environment(SettingsModel.self) private var settings
  @Environment(Keyboard.self) private var keyboard

  var body: some View {
    @Bindable var settings = settings
    @Bindable var keyboard = keyboard
    let groups = settings.groups(app)

    VStack(alignment: .leading, spacing: Space.sm) {
      DeskSearchField(
        prompt: "Search settings", text: $settings.query, width: nil,
        focusRequest: $keyboard.searching
      )
      .padding(.horizontal, Space.xxs)

      sections(groups, chosen: settings.shown(in: groups)?.id)
    }
  }

  private func sections(_ groups: [SettingsGroup], chosen: String?) -> some View {
    let shownGroups = groups.map { ($0, $0.found(settings.query)) }.filter { !$1.isEmpty }
    let pickable = shownGroups.flatMap(\.1).filter { $0.page == nil }.map(\.id)

    return ScrollView {
      VStack(alignment: .leading, spacing: 2) {
        ForEach(shownGroups, id: \.0.id) { group, rows in
          Text(group.title)
            .font(.system(size: 12.5, weight: .medium))
            .foregroundStyle(Palette.dim)
            .accessibilityAddTraits(.isHeader)
            .padding(.horizontal, Space.sm)
            .padding(.top, group.id == shownGroups.first?.0.id ? 0 : Space.lg)
            .padding(.bottom, Space.xs)

          ForEach(rows) { row in
            if let link = row.page {
              Link(destination: link) { SectionLabel(row: row, chosen: false) }.buttonStyle(.plain)
            } else {
              Button {
                settings.page = row.id
              } label: {
                SectionLabel(row: row, chosen: row.id == chosen)
              }
              .buttonStyle(.plain)
              .accessibilityAddTraits(row.id == chosen ? .isSelected : [])
            }
          }
        }
      }
      .padding(.bottom, Space.xxxl)
    }
    .scrollIndicators(.automatic)
    .fadesAtFoot()
    .overlay {
      if shownGroups.isEmpty { ContentUnavailableView.search(text: settings.query) }
    }
    .focusable()
    .focusEffectDisabled()
    .onKeyPress(.downArrow) { step(1, from: chosen, in: pickable) }
    .onKeyPress(.upArrow) { step(-1, from: chosen, in: pickable) }
    .focusSection()
  }

  private func step(_ by: Int, from chosen: String?, in ids: [String]) -> KeyPress.Result {
    guard !ids.isEmpty else { return .ignored }

    let at = chosen.flatMap(ids.firstIndex) ?? (by > 0 ? -1 : ids.count)

    settings.page = ids[min(max(at + by, 0), ids.count - 1)]

    return .handled
  }
}

private struct SectionLabel: View {
  private static let leastValue: CGFloat = 44

  let row: SettingsRow
  let chosen: Bool

  var body: some View {
    HStack(spacing: 11) {
      if let brandMark = row.brandMark {
        Image(brandMark)
          .renderingMode(.template)
          .resizable()
          .scaledToFit()
          .foregroundStyle(chosen ? Palette.accent : Palette.dim)
          .frame(width: 14, height: 14)
          .frame(width: 18)
      } else {
        Image(systemName: row.icon)
          .font(.system(size: 13.5, weight: .light))
          .foregroundStyle(chosen ? Palette.accent : Palette.dim)
          .frame(width: 18)
      }

      if row.value.isEmpty {
        title
      } else {
        ViewThatFits(in: .horizontal) {
          HStack(spacing: Space.sm) {
            title.fixedSize()
            Text(row.value).font(.system(size: 12)).foregroundStyle(Palette.dim)
              .frame(minWidth: Self.leastValue, idealWidth: Self.leastValue, maxWidth: .infinity, alignment: .trailing)
          }

          title
        }
      }
    }
    .lineLimit(1)
    .padding(.horizontal, Space.sm)
    .frame(maxWidth: .infinity, minHeight: 38, alignment: .leading)
    .rowHighlight(chosen: chosen, radius: Space.sm)
  }

  private var title: some View {
    Text(row.title).font(.system(size: 14)).foregroundStyle(chosen ? Palette.accent : Palette.muted)
  }
}
