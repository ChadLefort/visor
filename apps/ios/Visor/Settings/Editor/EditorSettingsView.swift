import SwiftUI
import VisorKit

struct EditorSettingsView: View {
  @Environment(AppModel.self) private var app
  let store: SettingsStore
  @State private var copilot = CopilotServerModel()

  private var editor: EditorSettingsBinding { EditorSettingsBinding(app: app, store: store) }

  var body: some View {
    SettingsList {
      Section {
        Toggle(isOn: editor.settings.inApp) {
          VStack(alignment: .leading, spacing: 2) {
            Text("Edit files in Visor")
            Text("Allow editing and saving files directly in the Code view.")
              .font(.footnote)
              .foregroundStyle(Palette.muted)
          }
        }

        if editor.current.inApp {
          Toggle(isOn: editor.settings.formatOnSave) {
            VStack(alignment: .leading, spacing: 2) {
              Text("Format on save")
              Text("Skips projects with no formatter settings.")
                .font(.footnote)
                .foregroundStyle(Palette.muted)
            }
          }

          Picker("Autosave", selection: editor.settings.autosave) {
            ForEach(AutosaveMode.allCases) { mode in
              Text(mode.label).tag(mode)
            }
          }

          Toggle(isOn: editor.settings.copilot) {
            VStack(alignment: .leading, spacing: 2) {
              Text("Copilot suggestions")
              Text("Sends what you type to GitHub.")
                .font(.footnote)
                .foregroundStyle(Palette.muted)
            }
          }

          if copilot.visible(offerDownload: editor.current.copilot) {
            PhoneCopilotRow(model: copilot)
          }
        }
      } header: {
        Text("In-app editor")
      } footer: {
        Text("All devices.")
      }
      .listRowBackground(Palette.panel)

      if editor.current.inApp {
        Section("Display") {
          Toggle("Word wrap", isOn: editor.settings.wordWrap)
          Toggle("Relative line numbers", isOn: editor.settings.relativeNumbers)
          Toggle("Indent guides", isOn: editor.settings.indentGuides)
          Toggle("Breadcrumbs", isOn: editor.settings.breadcrumbs)
        }
        .listRowBackground(Palette.panel)

        EditorLanguagesSection(languages: editor.settings.languages)
        EditorVimMappingsSection()
      }
    }
    .pageTitle("Editor")
    .task { await store.load(app.queries) }
    .task(id: app.client?.server.origin) { await copilot.load(client: app.client) }
    .task(id: copilot.polling) {
      guard copilot.polling else { return }

      while !Task.isCancelled, copilot.polling {
        try? await Task.sleep(for: .milliseconds(500))
        await copilot.load(client: app.client)
      }
    }
  }
}

private struct PhoneCopilotRow: View {
  @Environment(AppModel.self) private var app
  let model: CopilotServerModel

  var body: some View {
    if model.shownState == .downloading {
      VStack(alignment: .leading, spacing: 6) {
        HStack {
          Text("Downloading Copilot's language server...")
          Spacer()

          if let total = model.status?.total, total > 0 {
            Text("\(megabytes(model.status?.received ?? 0)) of \(megabytes(total)) MB")
              .font(.footnote.monospacedDigit())
              .foregroundStyle(Palette.dim)
          }
        }

        if let total = model.status?.total, total > 0 {
          ProgressView(value: model.status?.received ?? 0, total: total).tint(Palette.accent)
        } else {
          ProgressView()
        }
      }
    } else if model.shownState == .ready, model.status?.downloaded == true {
      HStack {
        VStack(alignment: .leading, spacing: 2) {
          Text("Copilot language server · 140 MB")

          if let error = model.removeError {
            Text(error).font(.footnote).foregroundStyle(Palette.red)
          }
        }

        Spacer()

        Button("Remove", role: .destructive) { model.remove(client: app.client) }
          .buttonStyle(.bordered)
          .disabled(model.removing)
      }
    } else {
      HStack {
        VStack(alignment: .leading, spacing: 2) {
          Text("Copilot language server")
          Text(model.status?.error ?? "From GitHub, about 100 MB.")
            .font(.footnote)
            .foregroundStyle(model.status?.error == nil ? Palette.muted : Palette.red)
        }

        Spacer()

        Button(model.status?.error == nil ? "Download" : "Try again") {
          model.download(client: app.client)
        }
        .buttonStyle(.bordered)
      }
    }
  }

  private func megabytes(_ bytes: Double) -> Int {
    Int((bytes / 1_000_000).rounded())
  }
}
