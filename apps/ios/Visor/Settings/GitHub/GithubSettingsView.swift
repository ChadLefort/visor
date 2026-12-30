import SwiftUI
import VisorKit

struct GithubSettingsView: View {
  @Environment(AppModel.self) private var app
  let store: SettingsStore

  var body: some View {
    SettingsList {
      Section {
        Picker("Repositories", selection: store.repositoryFilter) {
          ForEach(GithubRepositoryFilter.choices) { choice in
            Text(choice.label).tag(choice)
          }
        }
        .pickerStyle(.inline)
        .labelsHidden()
      } header: {
        Label("Repositories", mark: .github)
      } footer: {
        Text("Whose pull requests and runs appear on this instance. This instance only.")
      }
    }
    .pageTitle("GitHub")
    .task { await store.load(app.queries) }
  }
}
