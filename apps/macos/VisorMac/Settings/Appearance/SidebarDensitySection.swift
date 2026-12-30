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
    saving = compact

    Task {
      await store.saveAppearance(app, "sidebarDensity", .string(compact ? "compact" : "comfortable"))
      saving = nil
    }
  }
}
