import SwiftUI
import VisorKit

struct GithubSettingsView: View {
  @Environment(AppModel.self) private var app
  let store: SettingsStore

  var body: some View {
    SettingsList {
      Section {
        Picker("Repositories", selection: filter) {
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
      .listRowBackground(Palette.panel)
    }
    .pageTitle("GitHub")
    .task { await store.load(app.queries) }
  }

  private var filter: Binding<GithubRepositoryFilter> {
    Binding(
      get: { GithubRepositoryFilter.from(setting: store.value(.githubRepositories)?.string) },
      set: { choice in
        Task {
          if let value = choice.settingValue {
            await store.save(app.queries, now: [.githubRepositories: .string(value)])
          } else {
            await store.save(app.queries, remove: [.githubRepositories])
          }
        }
      }
    )
  }
}
