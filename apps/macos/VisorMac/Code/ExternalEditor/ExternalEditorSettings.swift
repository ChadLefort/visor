import AppKit
import SwiftUI
import VisorKit

struct ExternalEditorSections: View {
  @Environment(AppModel.self) private var app
  @State private var preferences = ExternalEditorPreferences.saved
  @State private var ssh = ""
  @State private var elsewhere: String?
  @FocusState private var focused: ExternalEditorKind?

  var body: some View {
    let editors = ExternalEditorKind.allCases.filter(\.installed)

    Group {
      Section {
        ForEach(editors) { editor in
          EditorChoiceRow(editor: editor, chosen: editor == preferences.editor) { preferences.editor = editor }
            .focused($focused, equals: editor)
            .onKeyPress(.downArrow) { step(1, from: editor, in: editors) }
            .onKeyPress(.upArrow) { step(-1, from: editor, in: editors) }
            .settingsRowHeight(52)
        }
      } header: {
        Text("Open projects and files in")
      } footer: {
        Text("Only editors installed on this Mac are listed. System default opens projects in Finder.")
      }

      if let origin = app.client?.server.origin {
        remote(origin)
      }
    }
    .onChange(of: preferences) { ExternalEditorPreferences.saved = preferences }
    .task(id: app.client?.server.origin) {
      guard let origin = app.client?.server.origin else { return }

      elsewhere = await Self.remoteHost(origin)
    }
  }

  @concurrent
  private static func remoteHost(_ origin: URL) async -> String? {
    ExternalEditor.isThisMac(origin) ? nil : ExternalEditor.hostName(origin)
  }

  private func remote(_ origin: URL) -> some View {
    Section {
      LabeledContent {
        TextField("SSH host", text: $ssh, prompt: Text("user@host"))
          .labelsHidden()
          .autocorrectionDisabled()
          .boardField()
          .frame(width: 260)
          .onChange(of: ssh) { save(ssh, for: origin) }
          .onChange(of: origin, initial: true) { ssh = preferences.ssh(for: origin) ?? "" }
      } label: {
        Text("SSH host")
        Text(
          valid
            ? "A host or alias from your SSH config. VS Code and Zed open remote projects through it, never on this Mac."
            : "Enter a host or alias from your SSH config. Ports, keys and proxies belong there."
        )
        .foregroundStyle(valid ? Palette.dim : Palette.red)
      }
    } header: {
      Text(elsewhere.map { "Remote projects on \($0)" } ?? "Remote projects")
    } footer: {
      if elsewhere == nil { Text("Used when this Visor runs on another computer.") }
    }
  }

  private var valid: Bool {
    let alias = ssh.trimmingCharacters(in: .whitespaces)

    return alias.isEmpty || EditorChoice.acceptsSSHHost(alias)
  }

  private func step(_ by: Int, from editor: ExternalEditorKind, in editors: [ExternalEditorKind]) -> KeyPress.Result {
    guard let at = editors.firstIndex(of: editor), editors.indices.contains(at + by) else { return .ignored }

    let next = editors[at + by]

    preferences.editor = next
    focused = next

    return .handled
  }

  private func save(_ ssh: String, for origin: URL) {
    let alias = ssh.trimmingCharacters(in: .whitespaces)

    guard alias.isEmpty || EditorChoice.acceptsSSHHost(alias) else { return }

    preferences.setSSH(alias, for: origin)
  }
}

private struct EditorChoiceRow: View {
  let editor: ExternalEditorKind
  let chosen: Bool
  let choose: () -> Void

  var body: some View {
    Button(action: choose) {
      HStack(spacing: Space.sm) {
        icon.frame(width: 28, height: 28).accessibilityHidden(true)
        Text(editor.name).foregroundStyle(Palette.text).lineLimit(1)
        Spacer(minLength: Space.md)

        if chosen {
          Image(systemName: "checkmark")
            .font(.system(size: 13, weight: .semibold))
            .foregroundStyle(Palette.accent)
            .accessibilityHidden(true)
        }
      }
    }
    .keyboardFocusable()
    .accessibilityAddTraits(chosen ? .isSelected : [])
  }

  @ViewBuilder
  private var icon: some View {
    if let image = editor.appIcon {
      Image(nsImage: image).resizable().interpolation(.high)
    } else {
      let tile = RoundedRectangle(cornerRadius: 5.5, style: .continuous)

      editor.mark.resizable().scaledToFit().frame(width: 14, height: 14)
        .foregroundStyle(Palette.text)
        .frame(width: 23, height: 23)
        .background(Palette.text.opacity(0.08), in: tile)
        .overlay { tile.strokeBorder(Palette.text.opacity(0.12)) }
    }
  }
}
