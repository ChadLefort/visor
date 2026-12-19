import SwiftUI
import VisorKit

struct ExternalEditorSettings: View {
  @Environment(AppModel.self) private var app
  @State private var preferences = ExternalEditorPreferences.saved
  @State private var ssh = ""

  var body: some View {
    SettingsList {
      Section {
        Picker("Open projects and files in", selection: $preferences.editor) {
          ForEach(ExternalEditorKind.allCases.filter(\.installed)) { Text($0.name).tag($0) }
        }
        .pickerStyle(.radioGroup)
      } header: {
        Text("Editor")
      } footer: {
        Text("Only editors installed on this Mac are listed. System default opens projects in Finder.")
      }
      .listRowBackground(Palette.panel)

      if let origin = app.client?.server.origin {
        Section {
          TextField("SSH host", text: $ssh, prompt: Text("user@host"))
            .font(.mono(12))
            .autocorrectionDisabled()
            .onChange(of: ssh) { save(ssh, for: origin) }
            .onChange(of: origin, initial: true) { ssh = preferences.ssh(for: origin) ?? "" }
        } header: {
          Text("Remote projects on \(origin.host() ?? "this Visor")")
        } footer: {
          Text(
            valid
              ? "Used when this Visor runs on another computer, by VS Code and Zed. Remote paths are never opened on this Mac."
              : "Enter a host or alias from your SSH config. Ports, keys and proxies belong there."
          )
          .foregroundStyle(valid ? Palette.muted : Palette.red)
        }
        .listRowBackground(Palette.panel)
      }
    }
    .onChange(of: preferences) { ExternalEditorPreferences.saved = preferences }
  }

  private var valid: Bool {
    let alias = ssh.trimmingCharacters(in: .whitespaces)

    return alias.isEmpty || EditorChoice.acceptsSSHHost(alias)
  }

  private func save(_ ssh: String, for origin: URL) {
    let alias = ssh.trimmingCharacters(in: .whitespaces)

    guard alias.isEmpty || EditorChoice.acceptsSSHHost(alias) else { return }

    preferences.setSSH(alias, for: origin)
  }
}
