import SwiftUI
import VisorKit

struct SearchEngineSection: View {
  let store: SettingsStore

  var body: some View {
    Section {
      LabeledContent("Search engine") {
        SearchEnginePicker(store: store, saved: .saved(store.value(.searchEngine)?.string))
      }
    } header: {
      Text("Search")
    } footer: {
      Text("Searches what you type in the browser's address field. Suggestions come only from it.")
    }
    .listRowBackground(Palette.panel)
  }
}

struct SearchEnginePicker: View {
  @Environment(AppModel.self) private var app
  let store: SettingsStore
  let saved: SearchEngine
  @State private var picked: SearchEngine?

  var body: some View {
    BoardPicker(
      title: "Search engine", selection: Binding(get: { picked ?? saved }, set: choose),
      choices: SearchEngine.all.map { ($0, $0.name) },
      mark: { NSImage(named: "SearchEngine-\($0.id)").map { MenuMark(image: $0) } })
  }

  private func choose(_ engine: SearchEngine) {
    picked = engine

    Task {
      await store.save(
        app.queries, now: engine.isStandard ? [:] : [.searchEngine: .string(engine.id)],
        remove: engine.isStandard ? [.searchEngine] : [])
      await app.live.refresh()
      if picked == engine { picked = nil }
    }
  }
}
