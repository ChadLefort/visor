import SwiftUI
import VisorKit

struct GithubSettingsView: View {
  let store: SettingsStore

  var body: some View {
    SettingsList {
      Section {
        LabeledContent {
          DeskSegments(
            label: "Repositories",
            selection: store.repositoryFilter,
            choices: GithubRepositoryFilter.choices.map { ($0, $0.label) }
          )
        } label: {
          Text("Repositories")
          Text("Whose pull requests and runs appear on this instance. This instance only.")
        }
      }
    }
  }
}
