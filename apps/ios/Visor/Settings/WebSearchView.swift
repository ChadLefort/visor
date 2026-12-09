import SwiftUI
import VisorKit

struct WebSearchView: View {
  @Environment(AppModel.self) private var app
  let store: SettingsStore
  @State private var keys = Resource<WebKeys>()

  var body: some View {
    List {
      Section {
        Picker("Web search", selection: provider(.webSearchProvider)) {
          Text(WebProviders.automatic).tag("")
          ForEach(WebProviders.search.choices) { Text($0.label).tag($0.id) }
        }
      } footer: {
        Text([WebProviders.search.automatic, keys.value?.status ?? ""].filter { !$0.isEmpty }.joined(separator: " "))
      }
      .listRowBackground(Palette.panel)

      Section {
        Picker("Reading web pages", selection: provider(.webFetchProvider)) {
          Text(WebProviders.automatic).tag("")
          ForEach(WebProviders.fetch.choices) { Text($0.label).tag($0.id) }
        }
      } footer: {
        Text(WebProviders.fetch.automatic)
      }
      .listRowBackground(Palette.panel)
    }
    .listScreen()
    .pageTitle("Web search")
    .task { await keys.load(app.client) { try await $0.webKeys() } }
  }

  private func provider(_ key: SettingKey) -> Binding<String> {
    Binding(
      get: { store.value(key)?.string ?? "" },
      set: { id in
        Task {
          await store.save(app.client, now: id.isEmpty ? [:] : [key: .string(id)], remove: id.isEmpty ? [key] : [])
        }
      }
    )
  }
}
