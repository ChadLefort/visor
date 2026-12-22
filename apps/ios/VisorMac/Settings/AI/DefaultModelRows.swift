import SwiftUI
import VisorKit

struct DefaultModelRows: View {
  @Environment(AppModel.self) private var app
  let store: SettingsStore
  var implicit: ModelReference?

  var body: some View {
    LabeledContent {
      ModelMenu(
        title: "Default model", purpose: "For new tasks and chats", none: "Use default model",
        selection: defaultModel)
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
  }

  private var savedModel: ModelReference? {
    if let implicit { return implicit }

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
}

struct ModelMenu: View {
  @Environment(AppModel.self) private var app
  let title: String
  var purpose: String?
  let none: String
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
        unset: ModelUnset(name: none, chosen: selection == nil) { selection = nil },
        showsManageLink: false
      )
    }
  }
}
