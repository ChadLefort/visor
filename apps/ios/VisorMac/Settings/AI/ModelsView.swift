import SwiftUI
import VisorKit

struct ModelsView: View {
  @Environment(AppModel.self) private var app
  let store: SettingsStore
  @State private var picker = PickerModels()

  var body: some View {
    SettingsList {
      Section {
        LabeledContent {
          ModelMenu(
            title: "Default model", purpose: "For new tasks and chats", none: "Use default model",
            captureKey: "settings-model", selection: defaultModel)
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
          Text("Faster answers for about twice the usage, on models that have it.")
        }

        LabeledContent {
          DeskSegments(
            label: "Keep conversations cached for", selection: cache,
            choices: PromptCache.choices.map { ($0.id, $0.label) })
        } label: {
          Text("Keep conversations cached for")
          Text("Replies within this time are faster and cheaper. The hour costs a little more to keep.")
        }

        DisclosureGroup("Custom model IDs") {
          SettingsField(title: "Provider ID") { TextField("Provider ID", text: store.text(.provider)).boardField() }
          SettingsField(title: "Model ID") { TextField("Model ID", text: store.text(.model)).boardField() }
        }
      } header: {
        Text("New tasks and chats")
      }

      Section {
        LabeledContent("Model") {
          ModelMenu(
            title: "Commit message model", purpose: "For commit messages", none: "Same as new chats",
            selection: commitModel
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
        SaveBar(count: store.pending.count, discard: store.discard) { await store.save(app.queries) }
          .padding(.bottom, Space.md)
          .frame(maxWidth: DesktopLayout.shared.pageWidth)
      }
    }
    .onDisappear { store.discard() }
    .task {
      async let catalog: Void = app.catalog.load()
      async let shown: Void = picker.load(app.client)

      _ = await (catalog, shown)
    }
  }

  // MARK: Models in the picker

  @ViewBuilder
  private var pickerModels: some View {
    Section {
      DeskSearchField(prompt: "Find a model", text: $picker.filter, width: nil)
    } header: {
      Text("Models in the picker")
    } footer: {
      if let problem = picker.visibility.problem {
        Text(problem).foregroundStyle(Palette.red)
      } else {
        Text(PickerModels.note)
      }
    }

    ForEach(picker.providers ?? []) { provider($0) }
  }

  private func provider(_ provider: PickerModels.Provider) -> some View {
    Section {
      LabeledContent {
        DeskSegments(
          label: "\(provider.name) models",
          selection: Binding(get: { provider.narrowed }, set: { picker.narrow(provider, $0, app: app) }),
          choices: [(false, "All models"), (true, "Only chosen")])
      } label: {
        Label {
          Text(provider.name)
          Text(provider.summary)
        } icon: {
          ProviderMark(provider: provider.name, size: 18)
        }
      }

      if provider.narrowed {
        ForEach(provider.matching) { model in
          Toggle(isOn: Binding(get: { picker.shows(model) }, set: { picker.show(model, $0, app: app) })) {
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
        ForEach(provider.matching) { model in
          HStack(spacing: Space.sm) {
            star(model)
            Text(model.name)
            Spacer()
            Text(model.id).font(.mono(11)).foregroundStyle(Palette.muted)
          }
        }
      }
    } footer: {
      Text(provider.rule)
    }
    .settingsSpan()
  }

  private func star(_ model: ModelOption) -> some View {
    let on = app.catalog.favorites.contains(ModelReference(model))

    return Button {
      picker.star(model, app: app)
    } label: {
      Image(systemName: on ? "star.fill" : "star").foregroundStyle(on ? Palette.yellow : Palette.dim)
    }
    .buttonStyle(HoverRowStyle(radius: 6))
    .hint(on ? "Remove \(model.name) from favorites" : "Add \(model.name) to favorites")
  }

  // MARK: Defaults

  private var savedModel: ModelReference? {
    guard let provider = store.value(.provider)?.string, let model = store.value(.model)?.string else { return nil }

    return ModelReference(provider: provider, modelId: model)
  }

  private var chosen: ModelOption? { app.catalog.option(for: savedModel) }

  private var defaultModel: Binding<ModelReference?> {
    Binding(
      get: { savedModel },
      set: { model in
        Task {
          if let model {
            await store.save(app.queries, now: [.provider: .string(model.provider), .model: .string(model.modelId)])
          } else {
            await store.save(app.queries, remove: [.provider, .model, .thinkingLevel])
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
            app.queries, now: level.isEmpty ? [:] : [.thinkingLevel: .string(level)],
            remove: level.isEmpty ? [.thinkingLevel] : [])
        }
      }
    )
  }

  private var fast: Binding<Bool> {
    Binding(
      get: { store.value(.fastMode)?.bool ?? false },
      set: { on in Task { await store.save(app.queries, now: [.fastMode: .bool(on)]) } }
    )
  }

  private var cache: Binding<String> {
    Binding(
      get: { store.value(.promptCache)?.string ?? PromptCache.standard },
      set: { cache in Task { await store.save(app.queries, now: [.promptCache: .string(cache)]) } }
    )
  }

  private var commitModel: Binding<ModelReference?> {
    Binding(
      get: { store.gitCommitModel },
      set: { model in
        Task {
          if let model {
            await store.save(app.queries, now: [.gitCommitModel: .string(model.rawValue)])
          } else {
            await store.save(app.queries, remove: [.gitCommitModel])
          }
        }
      }
    )
  }
}

private struct ModelMenu: View {
  @Environment(AppModel.self) private var app
  let title: String
  var purpose: String?
  let none: String
  var captureKey: String?
  @Binding var selection: ModelReference?
  @State private var open = false

  var body: some View {
    let picked = app.catalog.option(for: selection)

    Button {
      open = true
    } label: {
      PopUpLabel {
        if let selection { ProviderMark(provider: selection.provider, size: 16) }
        Text(picked?.name ?? selection?.rawValue ?? none)
      }
    }
    .buttonStyle(.plain)
    .boardPopUp()
    .accessibilityLabel(title)
    .anchoredPopover(isPresented: $open, arrowEdge: .bottom) {
      ModelPopover(
        title: title,
        context: .defaults,
        purpose: purpose,
        current: picked,
        selectedReference: selection,
        pick: { selection = ModelReference($0) },
        unset: ModelUnset(name: none, detail: nil, chosen: selection == nil) { selection = nil },
        showsManageLink: false
      )
    }
    #if DEBUG
      .showsForCapture(captureKey ?? "") { if captureKey != nil { open = true } }
    #endif
  }
}
