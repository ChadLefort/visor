import SwiftUI
import VisorKit

struct ModelsView: View {
  @Environment(AppModel.self) private var app
  let store: SettingsStore
  @State private var picker = PickerModels()

  var body: some View {
    SettingsList {
      Section {
        DefaultModelRows(store: store)

        Toggle(isOn: store.flag(.fastMode)) {
          Text("Fast mode")
          Text("Faster answers for about twice the usage, on models that have it.")
        }

        LabeledContent {
          DeskSegments(
            label: "Keep conversations cached for", selection: store.choice(.promptCache, or: PromptCache.standard),
            choices: PromptCache.choices.map { ($0.id, $0.label) })
        } label: {
          Text("Keep conversations cached for")
          Text("Replies within this time are faster and cheaper. The hour costs a little more to keep.")
        }

        Toggle(isOn: store.flag(.summarizeEarly, or: true)) {
          Text("Summarize long chats early")
          Text(
            "Costs less on some models, since every reply rereads the whole chat. The full chat stays to scroll back through."
          )
        }

        DisclosureGroup("Custom model IDs") {
          SettingsField(title: "Provider ID") { TextField("Provider ID", text: store.text(.provider)).boardField() }
          SettingsField(title: "Model ID") { TextField("Model ID", text: store.text(.model)).boardField() }
        }
        .foldsFromLabel()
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
    .savesStaged(store)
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
      DeskSearchField(prompt: "Find a model", text: $picker.filter, width: nil).environment(\.toolbarItemSpaced, true)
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
          Text(provider.summary).foregroundStyle(Palette.dim)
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
                Text(model.id).font(.mono(.tag)).foregroundStyle(Palette.muted)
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
            Text(model.id).font(.mono(.tag)).foregroundStyle(Palette.muted)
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
