import SwiftUI
import VisorKit

struct ModelsView: View {
  @Environment(AppModel.self) private var app
  let store: SettingsStore
  @State private var visibility = Resource<ModelVisibility>()
  @State private var filter = ""

  var body: some View {
    SettingsList {
      Section {
        LabeledContent {
          ModelMenu(
            title: "Default model", none: "Use default model", models: app.catalog.models, selection: defaultModel)
        } label: {
          Text("Default model")
          Text(savedModel?.rawValue ?? "Visor's default")
        }

        LabeledContent {
          BoardPicker(
            title: "Thinking", selection: thinking, choices: [("", "Use default thinking")] + levels.map { ($0, $0) })
        } label: {
          Text("Thinking")
          Text(
            chosen?.thinkingLevels.isEmpty == false
              ? "Supported by the selected model." : "Choose a listed model to see supported levels.")
        }

        Toggle(isOn: fast) {
          Text("Fast mode")
          Text("About twice the usage.")
        }

        LabeledContent {
          DeskSegments(
            label: "Keep conversations cached for", selection: cache,
            choices: PromptCache.choices.map { ($0.id, $0.label) })
        } label: {
          Text("Keep conversations cached for")
          Text("The hour costs a little more.")
        }

        DisclosureGroup("Custom model IDs") {
          SettingsField(title: "Provider ID") { TextField("Provider ID", text: text(.provider)) }
          SettingsField(title: "Model ID") { TextField("Model ID", text: text(.model)) }
        }
      } header: {
        Text("Models")
      } footer: {
        Text("For new tasks and chats.")
      }

      Section {
        LabeledContent("Model") {
          ModelMenu(
            title: "Commit message model", none: "Same as new chats", models: app.catalog.models, selection: commitModel
          )
        }
      } header: {
        Text("Commit messages")
      } footer: {
        Text("The model that writes Visor's commit messages.")
      }

      pickerModels
    }
    .safeAreaInset(edge: .bottom, spacing: 0) {
      if !store.pending.isEmpty {
        SaveBar(count: store.pending.count, discard: store.discard) { await store.save(app.client) }
          .padding(.bottom, Space.md)
          .frame(maxWidth: DesktopLayout.shared.pageWidth)
      }
    }
    .onDisappear { store.discard() }
    .task {
      async let catalog: Void = app.catalog.load()
      async let shown: Void = visibility.load(app.client) { try await $0.modelVisibility() }

      _ = await (catalog, shown)
    }
  }

  // MARK: Models in the picker

  @ViewBuilder
  private var pickerModels: some View {
    Section {
      HStack(spacing: Space.xs) {
        Image(systemName: "magnifyingglass").font(.system(size: 12.5)).foregroundStyle(Palette.dim)
        TextField("Find a model", text: $filter, prompt: Text("Find a model…")).labelsHidden().textFieldStyle(.plain)
      }
      .searchGlass()
    } header: {
      Text("Models in the picker")
    } footer: {
      if let problem = visibility.problem {
        Text(problem).foregroundStyle(Palette.red)
      } else {
        Text("A chat's current model always stays in its list. Star a model to keep it at the top of the pickers.")
      }
    }

    if let shown = visibility.value {
      ForEach(shown.models.byProvider, id: \.provider) { group in
        let matching = group.models.filter(matches)

        if !matching.isEmpty { provider(group.provider, models: group.models, matching: matching, in: shown) }
      }
    }
  }

  private func provider(
    _ name: String, models: [ModelOption], matching: [ModelOption], in shown: ModelVisibility
  )
    -> some View
  {
    let narrowed = shown.chosen[name] != nil

    return Section {
      LabeledContent {
        DeskSegments(
          label: "\(name) models",
          selection: Binding(get: { narrowed }, set: { only in choose(only ? models.map(\.id) : nil, of: name) }),
          choices: [(false, "All models"), (true, "Only chosen")])
      } label: {
        Label {
          Text(name)
          Text("\(models.filter(shown.shows).count) of \(models.count) shown")
        } icon: {
          ProviderMark(provider: name, size: 18)
        }
      }

      if narrowed {
        ForEach(matching) { model in
          Toggle(
            isOn: Binding(
              get: { shown.shows(model) }, set: { choose(shown.toggling(model.id, of: name, $0), of: name) })
          ) {
            HStack(spacing: Space.sm) {
              star(model)

              VStack(alignment: .leading, spacing: 1) {
                Text(model.name)
                Text(model.id).font(.mono(11)).foregroundStyle(Palette.muted)
              }
            }
          }
        }
      } else {
        ForEach(matching) { model in
          HStack(spacing: Space.sm) {
            star(model)
            Text(model.name)
            Spacer()
            Text(model.id).font(.mono(11)).foregroundStyle(Palette.muted)
          }
        }
      }
    } footer: {
      Text(
        narrowed
          ? "New models from \(name) stay hidden until you turn them on."
          : "Every model, including ones \(name) adds later.")
    }
    .settingsSpan()
  }

  private func star(_ model: ModelOption) -> some View {
    let on = app.catalog.favorites.contains(ModelReference(model))

    return Button {
      Task { await app.attempt("Couldn't change your favorites") { _ in try await app.catalog.star(model, !on) } }
    } label: {
      Image(systemName: on ? "star.fill" : "star").foregroundStyle(on ? Palette.yellow : Palette.dim)
    }
    .buttonStyle(.borderless)
    .help(on ? "Remove from favorites" : "Add to favorites")
    .accessibilityLabel(on ? "Remove \(model.name) from favorites" : "Add \(model.name) to favorites")
  }

  private func matches(_ model: ModelOption) -> Bool {
    let term = filter.trimmingCharacters(in: .whitespaces)

    return term.isEmpty || model.name.localizedCaseInsensitiveContains(term)
      || model.id.localizedCaseInsensitiveContains(term) || model.provider.localizedCaseInsensitiveContains(term)
  }

  private func choose(_ chosen: [String]?, of provider: String) {
    Task {
      guard
        let next = await app.attempt(
          "Couldn't change which \(provider) models show", { try await $0.showModels(chosen, of: provider) })
      else { return }

      visibility.set(next)
      await app.catalog.load()
    }
  }

  // MARK: Defaults

  private var savedModel: ModelReference? {
    guard let provider = store.value(.provider)?.string, let model = store.value(.model)?.string else { return nil }

    return ModelReference(provider: provider, modelId: model)
  }

  private var chosen: ModelOption? { app.catalog.models.first { ModelReference($0) == savedModel } }

  private var defaultModel: Binding<ModelReference?> {
    Binding(
      get: { savedModel },
      set: { model in
        Task {
          if let model {
            await store.save(app.client, now: [.provider: .string(model.provider), .model: .string(model.modelId)])
          } else {
            await store.save(app.client, remove: [.provider, .model, .thinkingLevel])
          }
        }
      }
    )
  }

  private var levels: [String] {
    let listed = (chosen?.thinkingLevels ?? []).map(\.rawValue)
    let saved = store.value(.thinkingLevel)?.string ?? ""

    return saved.isEmpty || listed.contains(saved) ? listed : listed + [saved]
  }

  private var thinking: Binding<String> {
    Binding(
      get: { store.value(.thinkingLevel)?.string ?? "" },
      set: { level in
        Task {
          await store.save(
            app.client, now: level.isEmpty ? [:] : [.thinkingLevel: .string(level)],
            remove: level.isEmpty ? [.thinkingLevel] : [])
        }
      }
    )
  }

  private var fast: Binding<Bool> {
    Binding(
      get: { store.value(.fastMode)?.bool ?? false },
      set: { on in Task { await store.save(app.client, now: [.fastMode: .bool(on)]) } }
    )
  }

  private var cache: Binding<String> {
    Binding(
      get: { store.value(.promptCache)?.string ?? PromptCache.standard },
      set: { cache in Task { await store.save(app.client, now: [.promptCache: .string(cache)]) } }
    )
  }

  private var commitModel: Binding<ModelReference?> {
    Binding(
      get: { store.gitCommitModel },
      set: { model in
        Task {
          if let model {
            await store.save(app.client, now: [.gitCommitModel: .string(model.rawValue)])
          } else {
            await store.save(app.client, remove: [.gitCommitModel])
          }
        }
      }
    )
  }

  private func text(_ key: SettingKey) -> Binding<String> {
    Binding(
      get: { store.value(key)?.string ?? "" },
      set: { text in
        let trimmed = text.trimmingCharacters(in: .whitespaces)

        store.stage(key, trimmed.isEmpty ? .null : .string(trimmed))
      }
    )
  }
}

private struct ModelMenu: View {
  let title: String
  let none: String
  let models: [ModelOption]
  @Binding var selection: ModelReference?

  var body: some View {
    let picked = models.first { ModelReference($0) == selection }

    Menu {
      Picker(title, selection: $selection) {
        Text(none).tag(ModelReference?.none)

        ForEach(models.byProvider, id: \.provider) { group in
          Section(group.provider) {
            ForEach(group.models) { Text($0.name).tag(Optional(ModelReference($0))) }
          }
        }

        if let selection, picked == nil { Text("\(selection.rawValue) (not listed)").tag(Optional(selection)) }
      }
      .pickerStyle(.inline)
      .labelsHidden()
    } label: {
      PopUpLabel {
        if let selection { ProviderMark(provider: selection.provider, size: 16) }
        Text(picked?.name ?? selection?.rawValue ?? none)
      }
    }
    .boardPopUp()
    .accessibilityLabel(title)
  }
}
