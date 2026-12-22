import SwiftUI

struct SettingsCardForm: FormStyle {
  func makeBody(configuration: Configuration) -> some View {
    SettingsCards(content: configuration.content)
      .labeledContentStyle(SettingsRowLabeled())
      .toggleStyle(SettingsRowSwitch())
  }
}

extension View {
  func settingsInline() -> some View { environment(\.settingsInline, true) }

  func settingsSpan() -> some View { containerValue(\.settingsSpan, true) }

  func settingsBare() -> some View { containerValue(\.settingsBare, true) }

  func settingsRowHeight(_ height: CGFloat) -> some View { containerValue(\.settingsRowHeight, height) }
}

extension EnvironmentValues {
  @Entry fileprivate(set) var settingsInline = false
}

extension ContainerValues {
  @Entry fileprivate var settingsSpan = false
  @Entry fileprivate var settingsBare = false
  @Entry fileprivate var settingsRowHeight = SettingsCard.rowHeight
}

private struct SettingsCards<Content: View>: View {
  let content: Content
  @Environment(\.settingsHeading) private var heading
  @Environment(\.pageColumnSpec) private var column
  @Environment(\.settingsInline) private var inline

  var body: some View {
    Group {
      if inline {
        cards
      } else {
        ScrollView {
          cards
            .padding(.top, heading == nil ? Space.lg : 0)
            .padding(.bottom, Space.xxxl)
            .pageColumnWidth(column.width, side: column.side)
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .scrollContentBackground(.hidden)
        .edgeFades()
      }
    }
    .font(.system(size: 14.5))
  }

  private var cards: some View {
    VStack(alignment: .leading, spacing: SettingsCard.gap) {
      if let heading { SettingsHeadingView(heading: heading) }

      ForEach(sections: content) { SectionCard(section: $0) }
    }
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

struct SettingsRowLabeled: LabeledContentStyle {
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
