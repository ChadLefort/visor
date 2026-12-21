import SwiftUI
import VisorKit

struct EditorSettingsView: View {
  @Environment(AppModel.self) private var app
  @Bindable private var editor = InAppEditorStore.shared
  @State private var copilot = CopilotServerModel()
  @State private var languagesSeen: [String] = []

  var body: some View {
    SettingsList {
      Section {
        Toggle(isOn: $editor.settings.inApp) {
          Text("Edit files in Visor")
          Text("Allow editing and saving files directly in the Code view.")
        }

        if editor.settings.inApp {
          Toggle(isOn: $editor.settings.formatOnSave) {
            Text("Format on save")
            Text("Skips projects with no formatter settings.")
          }

          LabeledContent("Autosave") {
            BoardPicker(
              title: "Autosave",
              selection: $editor.settings.autosave,
              choices: AutosaveMode.allCases.map { ($0, $0.label) }
            )
          }

          Toggle(isOn: $editor.settings.copilot) {
            Text("Copilot suggestions")
            Text("Sends what you type to GitHub.")
          }

          if copilot.visible(offerDownload: editor.settings.copilot) {
            CopilotServerRow(model: copilot)
          }
        }
      } header: {
        Text("In-app editor")
      } footer: {
        Text("This computer only.")
      }

      if editor.settings.inApp {
        Section {
          Toggle("Word wrap", isOn: $editor.settings.wordWrap)
          Toggle("Relative line numbers", isOn: $editor.settings.relativeNumbers)
          Toggle("Indent guides", isOn: $editor.settings.indentGuides)
          Toggle("Breadcrumbs", isOn: $editor.settings.breadcrumbs)
        } header: {
          Text("Display")
        }

        LanguageSettingsSection(languages: $editor.settings.languages, seen: languagesSeen)
        VimMappingsSection()
      }

      ExternalEditorSections()
    }
    .task {
      languagesSeen = await CodeSession.languagesSeen()
    }
    .task(id: app.client?.server.origin) {
      await copilot.load(client: app.client)
    }
    .task(id: copilot.polling) {
      guard copilot.polling else { return }

      while !Task.isCancelled, copilot.polling {
        try? await Task.sleep(for: .milliseconds(500))
        await copilot.load(client: app.client)
      }
    }
  }
}
