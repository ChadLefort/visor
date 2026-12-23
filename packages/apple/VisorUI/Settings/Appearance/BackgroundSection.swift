import SwiftUI
import VisorKit

struct BackgroundSection: View {
  @Environment(AppModel.self) private var app
  let store: SettingsStore
  @State private var saving: PageBackground?

  var body: some View {
    Section {
      picker.disabled(app.client == nil || saving != nil)
    } header: {
      Text("Background")
    } footer: {
      Text("Faint dots behind every page. All devices.")
    }
    .listRowBackground(Palette.panel)
  }

  private var chosen: Binding<PageBackground> {
    Binding(get: { saving ?? app.dashboard?.background ?? .dots }, set: save)
  }

  @ViewBuilder private var picker: some View {
    #if os(macOS)
      LabeledContent("Background") {
        DeskSegments(
          label: "Background", selection: chosen, choices: PageBackground.allCases.map { ($0, $0.title) })
      }
    #else
      Picker("Background", selection: chosen) {
        ForEach(PageBackground.allCases, id: \.self) { Text($0.title).tag($0) }
      }
    #endif
  }

  private func save(_ background: PageBackground) {
    guard let client = app.client else { return }

    saving = background

    Task {
      do {
        try await client.saveAppearance("background", .string(background.rawValue))
        await app.live.refresh()
      } catch {
        store.failure = error.localizedDescription
      }

      saving = nil
    }
  }
}
