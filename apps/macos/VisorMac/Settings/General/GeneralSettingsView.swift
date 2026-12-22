import AppKit
import SwiftUI

struct GeneralSettingsView: View {
  @State private var launchAtLogin = LaunchAtLogin.shared

  var body: some View {
    SettingsList {
      Section {
        Toggle(
          isOn: Binding(
            get: { launchAtLogin.isEnabled },
            set: { launchAtLogin.setEnabled($0) }
          )
        ) {
          Text("Launch Visor at login")
          Text("Start Visor automatically when you sign in to this Mac.")
        }

        if launchAtLogin.requiresApproval {
          SettingsAction(title: "Waiting for your approval") {
            Button("Open Login Items…") { launchAtLogin.openSystemSettings() }
              .buttonStyle(BoardButtonStyle())
          }
        }

        if let failure = launchAtLogin.failure {
          Text(failure).font(.system(size: 13)).foregroundStyle(Palette.red)
        }
      } header: {
        Text("Startup")
      } footer: {
        if launchAtLogin.requiresApproval {
          Text("Allow Visor in System Settings, Login Items, to finish.")
        }
      }
    }
    .onAppear { launchAtLogin.refresh() }
    .onReceive(NotificationCenter.default.publisher(for: NSApplication.didBecomeActiveNotification)) { _ in
      launchAtLogin.refresh()
    }
  }
}
