import SwiftUI
import VisorKit

struct ModelsView: View {
  @Environment(AppModel.self) private var app
  let store: SettingsStore
  @State private var pickingCommitModel = false
  @State private var picker = PickerModels()
  @State private var customIDs = false

  var body: some View {
    SettingsList {
      Section("New chats start on") {
        ForEach(app.catalog.models) { model in
          Button {
            Task { await choose(model) }
          } label: {
            ModelLine(provider: model.provider, name: model.name, chosen: ModelReference(model) == savedModel)
          }
        }

        if let unlisted {
          ModelLine(provider: unlisted.provider, name: unlisted.modelId, detail: "Custom model ID", chosen: true)
        }
      }
      .listRowBackground(Palette.panel)

      ModelDefaultsSection(store: store, levels: chosen?.thinkingLevels ?? [])

      Section {
        Button {
          withAnimation { customIDs.toggle() }
        } label: {
          HStack {
            Text("Custom model IDs").foregroundStyle(Palette.text)
            Spacer()
            Image(systemName: "chevron.right").font(.footnote.weight(.semibold)).foregroundStyle(Palette.dim)
              .rotationEffect(.degrees(customIDs ? 90 : 0))
          }
        }
        .accessibilityValue(customIDs ? "Expanded" : "Collapsed")

        if customIDs {
          SettingsField(title: "Provider ID") { idField("Provider ID", .provider) }
          SettingsField(title: "Model ID") { idField("Model ID", .model) }
        }
      }
      .listRowBackground(Palette.panel)

      Section {
        Button {
          pickingCommitModel = true
        } label: {
          LabeledContent("Commit messages", value: commitModelName).foregroundStyle(Palette.text)
        }
      }
      .listRowBackground(Palette.panel)

      PickerModelsSections(picker: picker)
    }
    .pageTitle("Models")
    .pinnedBar(.bottom, inset: false) {
      if !store.pending.isEmpty {
        SaveBar(count: store.pending.count, discard: store.discard) { await store.save(app.queries) }
      }
    }
    .onDisappear { store.discard() }
    .task { await picker.load(app.client) }
    .sheet(isPresented: $pickingCommitModel) {
      ModelPickerSheet(
        title: "Commit model", selected: store.gitCommitModel,
        useDefault: { Task { await store.save(app.queries, remove: [.gitCommitModel]) } }
      ) { option in
        Task { await store.save(app.queries, now: [.gitCommitModel: .string(ModelReference(option).rawValue)]) }
      }
    }
  }

  private var savedModel: ModelReference? {
    guard
      let provider = store.saved[SettingKey.provider.rawValue]?.string,
      let model = store.saved[SettingKey.model.rawValue]?.string
    else { return nil }

    return ModelReference(provider: provider, modelId: model)
  }

  private var unlisted: ModelReference? {
    guard let savedModel, !app.catalog.models.isEmpty else { return nil }

    return app.catalog.models.contains { ModelReference($0) == savedModel } ? nil : savedModel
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
    await store.save(app.queries, now: [.provider: .string(model.provider), .model: .string(model.id)])
  }

  private func idField(_ title: String, _ key: SettingKey) -> some View {
    TextField(title, text: store.text(key), prompt: Text(title))
      .font(.mono(15))
      .foregroundStyle(Palette.text)
      .verbatimInput()
  }
}

private let markColumn: CGFloat = 24

private struct ModelLine: View {
  let provider: String
  let name: String
  var detail: String?
  let chosen: Bool

  var body: some View {
    HStack(spacing: 12) {
      ProviderMark(provider: provider, size: 18).frame(width: markColumn)

      VStack(alignment: .leading, spacing: 2) {
        Text(name).foregroundStyle(Palette.text)

        if let detail { Text(detail).font(.footnote).foregroundStyle(Palette.muted) }
      }

      Spacer()

      if chosen { Image(systemName: "checkmark").foregroundStyle(Palette.accent).accessibilityLabel("Chosen") }
    }
  }
}

private struct PickerModelsSections: View {
  @Environment(AppModel.self) private var app
  @Bindable var picker: PickerModels

  var body: some View {
    Section {
      HStack(spacing: 12) {
        Image(systemName: "magnifyingglass").foregroundStyle(Palette.dim).frame(width: markColumn)
          .accessibilityHidden(true)
        TextField("Find a model", text: $picker.filter, prompt: Text("Find a model"))
          .verbatimInput()
          .submitLabel(.search)
      }
    } header: {
      Text("Models in the picker")
    } footer: {
      if let problem = picker.visibility.problem {
        Text(problem).foregroundStyle(Palette.red)
      } else {
        Text(PickerModels.note)
      }
    }
    .listRowBackground(Palette.panel)

    if let providers = picker.providers {
      if providers.isEmpty {
        Section {
          Text(picker.empty).foregroundStyle(Palette.muted)
        }
        .listRowBackground(Palette.panel)
      }

      ForEach(providers) { provider($0) }
    } else if picker.visibility.problem == nil {
      Section {
        GhostRows(label: "Loading the models", count: 3)
      }
    }
  }

  private func provider(_ provider: PickerModels.Provider) -> some View {
    Section {
      Picker(selection: Binding(get: { provider.narrowed }, set: { picker.narrow(provider, $0, app: app) })) {
        Text("All models").tag(false)
        Text("Only chosen").tag(true)
      } label: {
        HStack(spacing: 12) {
          ProviderMark(provider: provider.name, size: 18).frame(width: markColumn)

          VStack(alignment: .leading, spacing: 2) {
            Text(provider.name).foregroundStyle(Palette.text)
            Text(provider.summary).font(.footnote).foregroundStyle(Palette.muted)
          }
        }
      }

      ForEach(provider.matching) { model in
        if provider.narrowed {
          Toggle(isOn: Binding(get: { picker.shows(model) }, set: { picker.show(model, $0, app: app) })) {
            label(model)
          }
        } else {
          label(model)
        }
      }
    } footer: {
      Text(provider.rule)
    }
    .listRowBackground(Palette.panel)
  }

  private func label(_ model: ModelOption) -> some View {
    let on = app.catalog.favorites.contains(ModelReference(model))

    return HStack(spacing: 12) {
      Button(on ? "Unstar" : "Star", systemImage: on ? "star.fill" : "star") { picker.star(model, app: app) }
        .labelStyle(.iconOnly)
        .buttonStyle(.borderless)
        .foregroundStyle(on ? Palette.yellow : Palette.dim)
        .frame(width: markColumn)
        .accessibilityLabel(on ? "Remove \(model.name) from favorites" : "Add \(model.name) to favorites")

      VStack(alignment: .leading, spacing: 2) {
        Text(model.name).foregroundStyle(Palette.text)
        Text(model.id).font(.mono(12)).foregroundStyle(Palette.muted).lineLimit(1).truncationMode(.middle)
      }
    }
  }
}

struct ModelDefaultsSection: View {
  @Environment(AppModel.self) private var app
  let store: SettingsStore
  let levels: [ThinkingLevel]

  var body: some View {
    Section {
      Picker(selection: thinking) {
        Text("Default").tag("")
        ForEach(shownLevels, id: \.self) { level in
          Text(level).tag(level)
        }
      } label: {
        Text("Thinking").foregroundStyle(Palette.text)
      }

      Toggle(
        isOn: Binding(
          get: { store.value(.fastMode)?.bool ?? false },
          set: { on in Task { await store.save(app.queries, now: [.fastMode: .bool(on)]) } }
        )
      ) {
        Text("Fast mode").foregroundStyle(Palette.text)
      }

      Picker(selection: cache) {
        ForEach(PromptCache.choices) { Text($0.label).tag($0.id) }
      } label: {
        Text("Keep cached for").foregroundStyle(Palette.text)
      }

      Toggle(
        "Summarize long chats early",
        isOn: Binding(
          get: { store.value(.summarizeEarly)?.bool != false },
          set: { on in
            Task {
              await store.save(
                app.queries, now: on ? [:] : [.summarizeEarly: .bool(false)], remove: on ? [.summarizeEarly] : [])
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
            app.queries, now: level.isEmpty ? [:] : [.thinkingLevel: .string(level)],
            remove: level.isEmpty ? [.thinkingLevel] : [])
        }
      }
    )
  }

  private var cache: Binding<String> {
    Binding(
      get: { store.value(.promptCache)?.string ?? PromptCache.standard },
      set: { cache in Task { await store.save(app.queries, now: [.promptCache: .string(cache)]) } }
    )
  }
}
