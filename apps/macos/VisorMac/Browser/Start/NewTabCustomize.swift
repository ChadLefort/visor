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
  @State private var reorder = Reorder()

  var body: some View {
    let choices = NewTabChoices.shared
    let sections = choices.sections(app)
    let order = sections.map(\.id.rawValue)
    let shape = RoundedRectangle(cornerRadius: 12, style: .continuous)

    VStack(spacing: 0) {
      ForEach(reorder.arranged(sections, id: \.id.rawValue)) { section in
        row(section) { choices.turn(section.id, on: $0, app: app) }
          .contentShape(.rect)
          .contentShape(.focusEffect, shape)
          .focusable()
          .onKeyPress(keys: [.upArrow, .downArrow]) { press in
            guard press.modifiers.contains(.option),
              let place = Order.stepPlacement([order], section.id.rawValue, by: press.key == .upArrow ? -1 : 1),
              let moved = Order.moveWithin([order], section.id.rawValue, place)?.first
            else { return .ignored }

            choices.order(moved, app: app)

            return .handled
          }
          .reorderItem(section.id.rawValue, shape: AnyShape(shape))
      }
    }
    .reorderArea(reorder, order: order, axis: .vertical) { choices.order($0, app: app) }
  }

  private func row(_ section: NewTab.Section, turn: @escaping (Bool) -> Void) -> some View {
    HStack(spacing: Space.sm) {
      DragHandle()

      VStack(alignment: .leading, spacing: 2) {
        Text(section.id.words.name).font(.system(size: 15, weight: .medium))
          .foregroundStyle(section.on ? Palette.text : Palette.muted)
        Text(section.about).font(.system(size: 13)).foregroundStyle(Palette.muted)
          .fixedSize(horizontal: false, vertical: true)
      }

      Spacer(minLength: Space.sm)

      Toggle(section.id.words.name, isOn: Binding(get: { section.on }, set: { turn($0) }))
        .labelsHidden()
        .toggleStyle(BoardSwitchStyle())
    }
    .padding(.vertical, Space.xxs)
    .frame(minHeight: 60)
  }
}
