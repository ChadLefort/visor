import SwiftUI
import VisorKit

struct GithubSettingsView: View {
  @Environment(AppModel.self) private var app
  let store: SettingsStore

  var body: some View {
    SettingsList {
      Section {
        LabeledContent {
          DeskSegments(
            label: "Repositories",
            selection: filter,
            choices: GithubRepositoryFilter.choices.map { ($0, $0.label) }
          )
        } label: {
          Text("Repositories")
          Text("Whose pull requests and runs appear on this instance. This instance only.")
        }
      } header: {
        HStack(spacing: Space.xs) {
          Image("Brand-Github")
            .renderingMode(.template)
            .resizable()
            .scaledToFit()
            .frame(width: 16, height: 16)
            .foregroundStyle(Palette.text)
          Text("GitHub")
        }
      }
    }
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
