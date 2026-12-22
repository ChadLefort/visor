import SwiftUI
import VisorKit

struct WebSearchView: View {
  @Environment(AppModel.self) private var app
  let store: SettingsStore
  @State private var keys = Resource<WebKeys>()

  var body: some View {
    SettingsList {
      Section {
        choice("Web search", .webSearchProvider, WebProviders.search.choices)
      } footer: {
        Text([WebProviders.search.automatic, keys.value?.status ?? ""].filter { !$0.isEmpty }.joined(separator: " "))
      }
      .listRowBackground(Palette.panel)

      Section {
        choice("Reading web pages", .webFetchProvider, WebProviders.fetch.choices)
      } footer: {
        Text(WebProviders.fetch.automatic)
      }
      .listRowBackground(Palette.panel)
    }
    .pageTitle("Web search")
    .task { await keys.load(app.client) { try await $0.webKeys() } }
  }

  private func choice(_ title: String, _ key: SettingKey, _ choices: [ContractChoice]) -> some View {
    #if canImport(UIKit)
      Picker(title, selection: provider(key)) {
        Text(WebProviders.automatic).tag("")
        ForEach(choices) { Text($0.label).tag($0.id) }
      }
    #else
      LabeledContent(title) {
        DeskSegments(
          label: title, selection: provider(key),
          choices: [("", WebProviders.automatic)] + choices.map { ($0.id, $0.label) })
      }
    #endif
  }

  private func provider(_ key: SettingKey) -> Binding<String> {
    Binding(
      get: { store.value(key)?.string ?? "" },
      set: { id in
        Task {
          await store.save(app.queries, now: id.isEmpty ? [:] : [key: .string(id)], remove: id.isEmpty ? [key] : [])
        }
      }
    )
  }
}
