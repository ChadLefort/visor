import SwiftUI
import VisorKit

struct AppearanceView: View {
  @Environment(AppModel.self) private var app
  let store: SettingsStore
  @AppStorage(ThemeSettings.override) private var override = ""

  var body: some View {
    SettingsList {
      ThemeGrid()
      WindowLookSection()
      SidebarDensitySection(store: store)
      ConversationLookSection(store: store)
    }
    .onChange(of: override) { Appearance.update(app.dashboard) }
  }
}
