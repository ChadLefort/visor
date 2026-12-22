import SwiftUI
import VisorKit

struct ModelsView: View {
  @Environment(AppModel.self) private var app
  let store: SettingsStore
  @State private var pickingCommitModel = false

  var body: some View {
    List {
      Section("New chats start on") {
        ForEach(app.catalog.models) { model in
          Button {
            Task { await choose(model) }
          } label: {
            HStack(spacing: 12) {
              ProviderMark(provider: model.provider, size: 18)
              Text(model.name).foregroundStyle(Palette.text)
              Spacer()
              if store.value(.provider)?.string == model.provider && store.value(.model)?.string == model.id {
                Image(systemName: "checkmark").foregroundStyle(Palette.accent)
              }
            }
          }
        }
      }
      .listRowBackground(Palette.panel)

      ModelDefaultsSection(store: store, levels: chosen?.thinkingLevels ?? [])

      Section {
        Button {
          pickingCommitModel = true
        } label: {
          LabeledContent("Commit messages", value: commitModelName).foregroundStyle(Palette.text)
        }
      }
      .listRowBackground(Palette.panel)
    }
    .listScreen()
    .pageTitle("Models")
    .sheet(isPresented: $pickingCommitModel) {
      ModelPickerSheet(
        title: "Commit model", selected: store.gitCommitModel,
        useDefault: { Task { await store.save(app.client, remove: [.gitCommitModel]) } }
      ) { option in
        Task { await store.save(app.client, now: [.gitCommitModel: .string(ModelReference(option).rawValue)]) }
      }
    }
  }

  private var chosen: ModelOption? {
    let provider = store.value(.provider)?.string
    let id = store.value(.model)?.string

    return app.catalog.models.first { $0.provider == provider && $0.id == id } ?? app.catalog.defaultModel
  }

  private var commitModelName: String {
    guard let reference = store.gitCommitModel else { return "Same as new chats" }

    return app.catalog.models.first { ModelReference($0) == reference }?.shortName ?? reference.modelId
  }

  private func choose(_ model: ModelOption) async {
    await store.save(app.client, now: [.provider: .string(model.provider), .model: .string(model.id)])
  }

}

struct ModelDefaultsSection: View {
  @Environment(AppModel.self) private var app
  let store: SettingsStore
  let levels: [ThinkingLevel]

  var body: some View {
    Section {
      Picker("Thinking", selection: thinking) {
        Text("Default").tag("")
        ForEach(shownLevels, id: \.self) { level in
          Text(level).tag(level)
        }
      }

      Toggle(
        "Fast mode",
        isOn: Binding(
          get: { store.value(.fastMode)?.bool ?? false },
          set: { on in Task { await store.save(app.client, now: [.fastMode: .bool(on)]) } }
        ))

      Picker("Keep cached for", selection: cache) {
        ForEach(PromptCache.choices) { Text($0.label).tag($0.id) }
      }

      Toggle(
        "Summarize long chats early",
        isOn: Binding(
          get: { store.value(.summarizeEarly)?.bool != false },
          set: { on in
            Task {
              await store.save(
                app.client, now: on ? [:] : [.summarizeEarly: .bool(false)], remove: on ? [.summarizeEarly] : [])
            }
          }
        ))
    } footer: {
      Text(
        "Fast mode costs about twice the usage. Summarizing early costs less on some models, since every reply rereads the whole chat. The full chat stays to scroll back through."
      )
    }
    .listRowBackground(Palette.panel)
  }

  private var saved: String { store.value(.thinkingLevel)?.string ?? "" }

  private var shownLevels: [String] {
    let listed = levels.map(\.rawValue)

    return saved.isEmpty || listed.contains(saved) ? listed : listed + [saved]
  }

  private var thinking: Binding<String> {
    Binding(
      get: { saved },
      set: { level in
        Task {
          await store.save(
            app.client, now: level.isEmpty ? [:] : [.thinkingLevel: .string(level)],
            remove: level.isEmpty ? [.thinkingLevel] : [])
        }
      }
    )
  }

  private var cache: Binding<String> {
    Binding(
      get: { store.value(.promptCache)?.string ?? PromptCache.standard },
      set: { cache in Task { await store.save(app.client, now: [.promptCache: .string(cache)]) } }
    )
  }
}
