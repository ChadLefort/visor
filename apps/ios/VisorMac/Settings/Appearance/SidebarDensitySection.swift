import SwiftUI
import VisorKit

struct SidebarDensitySection: View {
  @Environment(AppModel.self) private var app
  let store: SettingsStore
  @State private var saving: Bool?

  var body: some View {
    Section {
      LabeledContent {
        DeskSegments(
          label: "Sidebar",
          selection: Binding(get: { saving ?? app.dashboard?.compactSidebar ?? true }, set: save),
          choices: [(false, "Comfortable"), (true, "Compact")])
      } label: {
        Text("Density")
        Text("How much each conversation in the sidebar shows")
      }
      .disabled(app.client == nil || saving != nil)
    } header: {
      Text("Sidebar")
    } footer: {
      Text("All devices.")
    }
  }

  private func save(_ compact: Bool) {
    guard let client = app.client else { return }

    saving = compact

    Task {
      do {
        try await client.saveAppearance("sidebarDensity", .string(compact ? "compact" : "comfortable"))
        await app.live.refresh()
      } catch {
        store.failure = error.localizedDescription
      }

      saving = nil
    }
  }
}
