import SwiftUI
import VisorKit

struct ModelPickerSheet: View {
  @Environment(AppModel.self) private var app
  @Environment(\.dismiss) private var dismiss
  let title: String
  let current: ModelOption?
  let selectedReference: ModelReference?
  let thinking: ThinkingLevel?
  var fast: Bool?
  let pickModel: (ModelOption) -> Void
  var pickThinking: ((ThinkingLevel) -> Void)?
  var pickFast: (Bool) -> Void = { _ in }
  var useDefault: (() -> Void)?

  init(
    current: ModelOption?, thinking: ThinkingLevel, fast: Bool? = nil,
    pickModel: @escaping (ModelOption) -> Void,
    pickThinking: @escaping (ThinkingLevel) -> Void,
    pickFast: @escaping (Bool) -> Void = { _ in }
  ) {
    title = "Model"
    self.current = current
    selectedReference = current.map(ModelReference.init)
    self.thinking = thinking
    self.fast = fast
    self.pickModel = pickModel
    self.pickThinking = pickThinking
    self.pickFast = pickFast
    useDefault = nil
  }

  /// Model-only picker with an optional "Use default model" choice.
  init(
    title: String = "Model", selected: ModelReference?,
    useDefault: (() -> Void)? = nil,
    pickModel: @escaping (ModelOption) -> Void
  ) {
    self.title = title
    current = nil
    selectedReference = selected
    thinking = nil
    fast = nil
    self.pickModel = pickModel
    pickThinking = nil
    self.useDefault = useDefault
  }

  var body: some View {
    NavigationStack {
      List {
        if let thinking, let pickThinking, let levels = current?.thinkingLevels, levels.count > 1 {
          Section("Thinking") {
            Picker("Thinking", selection: Binding(get: { thinking }, set: { pickThinking($0) })) {
              ForEach(levels, id: \.self) { Text($0.rawValue.capitalized).tag($0) }
            }
            .pickerStyle(.segmented)
            .listRowBackground(Color.clear)
          }
        }

        if let fast, current?.fast == true {
          Section {
            Toggle("Fast mode", isOn: Binding(get: { fast }, set: { pickFast($0) }))
          } footer: {
            Text("Quicker answers for about twice the usage.")
          }
          .listRowBackground(Palette.panel)
        }

        if let useDefault { defaultModelSection(useDefault) }

        if app.catalog.models.isEmpty, app.catalog.loading {
          Section { GhostRows(label: "Loading models", count: 5) }
        } else if app.catalog.models.isEmpty {
          unavailable
        }

        ForEach(groups, id: \.provider) { group in
          Section {
            ForEach(group.models) { option in
              Button {
                pickModel(option)
                dismiss()
              } label: {
                HStack(spacing: 12) {
                  ProviderMark(provider: option.provider, size: 18)
                  Text(option.name).foregroundStyle(Palette.text)
                  Spacer()
                  if option.id == selectedReference?.modelId && option.provider == selectedReference?.provider {
                    Image(systemName: "checkmark").foregroundStyle(Palette.accent)
                  }
                }
              }
            }
          } header: {
            Text(group.provider.capitalized)
          }
          .listRowBackground(Palette.panel)
        }
      }
      .scrollContentBackground(.hidden)
      .navigationTitle(title)
      .navigationBarTitleDisplayMode(.inline)
      .toolbar { ToolbarItem(placement: .topBarLeading) { Button("Close", systemImage: "xmark") { dismiss() } } }
    }
    .presentationDetents([.medium, .large])
    .task { if app.catalog.models.isEmpty { await app.catalog.load() } }
  }

  private func defaultModelSection(_ action: @escaping () -> Void) -> some View {
    Section {
      Button {
        action()
        dismiss()
      } label: {
        HStack(spacing: 12) {
          Image(systemName: "sparkles").frame(width: 18).foregroundStyle(Palette.accent)
          VStack(alignment: .leading, spacing: 2) {
            Text("Default model").foregroundStyle(Palette.text)
            if let fallback = app.catalog.defaultModel {
              Text(fallback.shortName).font(.caption).foregroundStyle(Palette.muted)
            }
          }
          Spacer()
          if selectedReference == nil { Image(systemName: "checkmark").foregroundStyle(Palette.accent) }
        }
      }
    }
    .listRowBackground(Palette.panel)
  }

  private var unavailable: some View {
    Section {
      Text(app.catalog.problem ?? "Visor didn't list any models.").foregroundStyle(Palette.muted)
      Button("Try again") { Task { await app.catalog.load() } }
    }
    .listRowBackground(Palette.panel)
  }

  private var groups: [(provider: String, models: [ModelOption])] {
    Dictionary(grouping: app.catalog.models, by: \.provider).map { ($0.key, $0.value) }.sorted {
      $0.provider < $1.provider
    }
  }
}
