import SwiftUI
import VisorKit

struct SearchEngineSection: View {
  @Environment(AppModel.self) private var app
  let store: SettingsStore
  @State private var picked: SearchEngine?

  var body: some View {
    Section {
      LabeledContent("Search engine") {
        BoardPicker(
          title: "Search engine",
          selection: Binding(get: { picked ?? .saved(store.value(.searchEngine)?.string) }, set: choose),
          choices: SearchEngine.all.map { ($0, $0.name) }
        )
      }
    } header: {
      Text("Search")
    } footer: {
      Text("Searches what you type in the browser's address field. Suggestions come only from it.")
    }
    .listRowBackground(Palette.panel)
  }

  private func choose(_ engine: SearchEngine) {
    picked = engine

    Task {
      await store.save(
        app.queries, now: engine.isStandard ? [:] : [.searchEngine: .string(engine.id)],
        remove: engine.isStandard ? [.searchEngine] : [])
      if picked == engine { picked = nil }
      await app.live.refresh()
    }
  }
}
