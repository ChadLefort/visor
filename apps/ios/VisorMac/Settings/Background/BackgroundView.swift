import ServiceManagement
import SwiftUI
import VisorKit

struct BackgroundView: View {
  @Environment(AppModel.self) private var app
  @State private var login = SMAppService.mainApp.status

  var body: some View {
    SettingsList {
      Section {
        Toggle("Open Visor at login", isOn: Binding(get: { login == .enabled }, set: openAtLogin))

        if login == .requiresApproval {
          SettingsAction(title: "Waiting for your approval") {
            Button("Open Login Items…") { SMAppService.openSystemSettingsLoginItems() }
          }
        }
      } header: {
        Text("This Mac")
      } footer: {
        if login == .requiresApproval { Text("Allow Visor in System Settings, Login Items, to finish.") }
      }
      .listRowBackground(Palette.panel)
    }
  }

  private func openAtLogin(_ on: Bool) {
    do {
      if on { try SMAppService.mainApp.register() } else { try SMAppService.mainApp.unregister() }
    } catch {
      app.failure = "Couldn't change Open Visor at login: \(error.localizedDescription)"
    }

    login = SMAppService.mainApp.status
  }
}
