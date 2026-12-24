import SwiftUI
import VisorKit

struct UpdatesSection: View {
  @Environment(AppModel.self) private var app
  @Environment(\.openURL) private var openURL
  let store: SettingsStore

  var body: some View {
    Section {
      if let release = app.dashboard?.newRelease {
        SettingsAction(title: release.title, detail: release.update) {
          Button(ReleaseCheckWords.shared.link) { openURL(release.url) }
        }
      }

      Toggle(
        isOn: Binding(
          get: { store.value(.releaseCheck)?.bool != false },
          set: { on in
            Task {
              await store.save(
                app.queries, now: on ? [:] : [.releaseCheck: .bool(false)], remove: on ? [.releaseCheck] : [])
            }
          })
      ) {
        Text(ReleaseCheckWords.shared.label)
        Text(ReleaseCheckWords.shared.note)
      }
    } header: {
      Text("Updates")
    }
    .listRowBackground(Palette.panel)
  }
}
