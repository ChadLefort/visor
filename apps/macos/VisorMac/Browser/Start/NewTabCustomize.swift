import SwiftUI
import VisorKit

struct NewTabCustomize: View {
  @Environment(AppModel.self) private var app
  let start: BrowserStart
  @State private var store = SettingsStore()

  var body: some View {
    VStack(alignment: .leading, spacing: Space.sm) {
      HStack {
        Text("Customize new tab").font(.system(size: 16, weight: .semibold)).foregroundStyle(Palette.text)
          .accessibilityAddTraits(.isHeader)

        Spacer(minLength: Space.sm)

        Button("Done") { DeskMotion.panel { start.customizing = false } }
          .buttonStyle(BoardButtonStyle(prominent: true))
      }

      NewTabSectionList()

      Rectangle().fill(Palette.borderSubtle).frame(height: 1)

      ViewThatFits(in: .horizontal) {
        HStack(spacing: Space.sm) {
          engineTitle
          Spacer(minLength: 0)
          enginePicker
        }

        VStack(alignment: .leading, spacing: Space.xs) {
          engineTitle
          enginePicker
        }
      }
      .frame(minHeight: 44)

      Button("Reset sections") { NewTabChoices.shared.reset(app) }.buttonStyle(BoardButtonStyle())
    }
    .padding(Space.md)
    .glassPanel(radius: 16)
    .shadow(color: .black.opacity(0.2), radius: 16, y: 6)
  }

  private var engineTitle: some View {
    Text("Search engine").font(.system(size: 15, weight: .medium)).foregroundStyle(Palette.text).lineLimit(1)
  }

  private var enginePicker: some View {
    SearchEnginePicker(store: store, saved: app.dashboard?.searchEngine ?? .saved(nil))
  }
}

struct NewTabSettingsSection: View {
  @Environment(AppModel.self) private var app

  var body: some View {
    Section {
      NewTabSectionList()

      SettingsAction(title: "Go back to the standard sections") {
        Button("Reset") { NewTabChoices.shared.reset(app) }
      }
    } header: {
      Text("New tab")
    } footer: {
      Text("What a new tab shows, in this order. Drag to reorder, or focus a row and press ⌥↑ or ⌥↓.")
    }
    .listRowBackground(Palette.panel)
  }
}

private struct NewTabSectionList: View {
  @Environment(AppModel.self) private var app

  var body: some View {
    let choices = NewTabChoices.shared
    let sections = choices.sections(app)

    SwitchRows(
      rows: sections.map {
        SwitchRow(id: $0.id.rawValue, name: $0.id.words.name, about: $0.about, isOn: $0.on)
      }
    ) { id, on in
      if let section = sections.first(where: { $0.id.rawValue == id }) { choices.turn(section.id, on: on, app: app) }
    } arrange: {
      choices.order($0, app: app)
    }
  }
}
