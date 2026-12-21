import SwiftUI

struct SettingsCardForm: FormStyle {
  func makeBody(configuration: Configuration) -> some View {
    SettingsCards(content: configuration.content)
      .labeledContentStyle(SettingsRowLabeled())
      .toggleStyle(SettingsRowSwitch())
  }
}

extension View {
  func settingsSpan() -> some View { containerValue(\.settingsSpan, true) }

  func settingsBare() -> some View { containerValue(\.settingsBare, true) }

  func settingsRowHeight(_ height: CGFloat) -> some View { containerValue(\.settingsRowHeight, height) }
}

extension ContainerValues {
  @Entry fileprivate var settingsSpan = false
  @Entry fileprivate var settingsBare = false
  @Entry fileprivate var settingsRowHeight = SettingsCard.rowHeight
}

private enum SettingsLook {
  static let pairedCard: CGFloat = 520
  static let pairedRows = 8
  static let pairedDifference = 1
}

private struct SettingsCards<Content: View>: View {
  let content: Content
  @State private var width: CGFloat = 0
  @Environment(\.settingsHeading) private var heading

  var body: some View {
    ScrollView {
      Group(sections: content) { sections in
        let paired = width >= SettingsLook.pairedCard * 2 + SettingsCard.gap

        VStack(alignment: .leading, spacing: SettingsCard.gap) {
          if let heading { SettingsHeadingView(heading: heading) }

          ForEach(Self.rows(sections, paired: paired), id: \.self) { row in
            HStack(alignment: .top, spacing: SettingsCard.gap) {
              ForEach(row, id: \.self) { index in
                SectionCard(section: sections[index]).frame(maxHeight: .infinity, alignment: .top)
              }
            }
            .fixedSize(horizontal: false, vertical: true)
          }
        }
      }
      .padding(.top, heading == nil ? Space.lg : 0)
      .padding(.bottom, Space.xxxl)
      .onGeometryChange(for: CGFloat.self) {
        $0.size.width
      } action: {
        width = $0
      }
    }
    .scrollContentBackground(.hidden)
    .font(.system(size: 14.5))
  }

  private static func rows(_ sections: SectionCollection, paired: Bool) -> [[Int]] {
    var rows: [[Int]] = []
    var waiting: Int?

    for (index, section) in sections.enumerated() {
      let alone =
        !paired || section.containerValues.settingsSpan || section.containerValues.settingsBare
        || section.content.count > SettingsLook.pairedRows

      if alone {
        if let held = waiting { rows.append([held]) }
        waiting = nil
        rows.append([index])
      } else if let held = waiting,
        abs(sections[held].content.count - section.content.count) <= SettingsLook.pairedDifference
      {
        rows.append([held, index])
        waiting = nil
      } else if let held = waiting {
        rows.append([held])
        waiting = index
      } else {
        waiting = index
      }
    }

    if let held = waiting { rows.append([held]) }

    return rows
  }
}

private struct SectionCard: View {
  let section: SectionConfiguration

  var body: some View {
    if section.containerValues.settingsBare {
      section.content.frame(maxWidth: .infinity, alignment: .leading)
    } else {
      card
    }
  }

  @ViewBuilder
  private var card: some View {
    let titled = !section.header.isEmpty
    let block = section.containerValues.settingsSpan && section.content.count == 1

    VStack(alignment: .leading, spacing: 0) {
      if titled {
        VStack(alignment: .leading, spacing: Space.xxs) {
          section.header.font(.system(size: 17, weight: .semibold)).foregroundStyle(Palette.text)
          note
        }
        .padding(.horizontal, SettingsCard.sides)
        .padding(.top, Space.lg)
        .padding(.bottom, 14)
      }

      ForEach(Array(section.content.enumerated()), id: \.element.id) { index, row in
        row
          .padding(.vertical, Space.sm)
          .frame(maxWidth: .infinity, minHeight: row.containerValues.settingsRowHeight, alignment: .leading)
          .padding(.horizontal, SettingsCard.sides)
          .overlay(alignment: .top) {
            if titled && !block || index > 0 { Rectangle().fill(CardLook.hairline).frame(height: 1) }
          }
      }

      if !titled, !section.footer.isEmpty {
        Spacer(minLength: 0)
        note.padding(.horizontal, SettingsCard.sides).padding(.top, Space.xxs).padding(.bottom, Space.lg)
      }
    }
    .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
    .boardCard()
  }

  private var note: some View {
    section.footer.font(.system(size: 13)).foregroundStyle(Palette.dim).fixedSize(horizontal: false, vertical: true)
  }
}

private struct SettingsRowTitle<Label: View>: View {
  let label: Label

  var body: some View {
    Group(subviews: label) { lines in
      VStack(alignment: .leading, spacing: 3) {
        if let title = lines.first { title.foregroundStyle(Palette.text) }

        ForEach(lines.dropFirst()) { note in
          note.font(.system(size: 12.5)).foregroundStyle(Palette.dim)
        }
      }
    }
  }
}

private struct SettingsRowLabeled: LabeledContentStyle {
  func makeBody(configuration: Configuration) -> some View {
    HStack(spacing: 0) {
      SettingsRowTitle(label: configuration.label)
      Spacer(minLength: Space.xl)
      configuration.content.foregroundStyle(Palette.muted)
    }
  }
}

struct SettingsRowSwitch: ToggleStyle {
  func makeBody(configuration: Configuration) -> some View {
    HStack(spacing: 0) {
      SettingsRowTitle(label: configuration.label)
      Spacer(minLength: Space.xl)
      Toggle(isOn: configuration.$isOn) { configuration.label }.toggleStyle(BoardSwitchStyle()).labelsHidden()
    }
  }
}
