import SwiftUI
import VisorKit

/// Every model the pickers offer, by provider, with thinking and fast mode for the one in use.
struct ModelPickerSheet: View {
  @Environment(AppModel.self) private var app
  @Environment(\.dismiss) private var dismiss
  let current: ModelOption?
  let thinking: ThinkingLevel
  /// Fast mode as it stands, or nil where there's no switch for it, like a new chat.
  var fast: Bool?
  let pickModel: (ModelOption) -> Void
  let pickThinking: (ThinkingLevel) -> Void
  var pickFast: (Bool) -> Void = { _ in }

  var body: some View {
    NavigationStack {
      List {
        if let levels = current?.thinkingLevels, levels.count > 1 {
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
                  if option.id == current?.id && option.provider == current?.provider {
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
      .navigationTitle("Model")
      .navigationBarTitleDisplayMode(.inline)
      .toolbar { ToolbarItem(placement: .topBarLeading) { Button("Close", systemImage: "xmark") { dismiss() } } }
    }
    .presentationDetents([.medium, .large])
    .task { if app.catalog.models.isEmpty { await app.catalog.load() } }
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
