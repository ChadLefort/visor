import SwiftUI
import VisorKit

struct CronRunOptions: View {
  @Environment(AppModel.self) private var app
  @Binding var draft: CronDraft
  @State private var pickingModel = false

  var body: some View {
    if let scripts = app.dashboard?.scripts { script(scripts) }

    model

    Section {
      Toggle(VmWords.shared.cron.label, isOn: Binding(get: { inVm }, set: { draft.inVm = $0 }))
        .disabled(tools.value?.missing != nil && !inVm)
    } footer: {
      if let note = draft.vmNote(runsInVm: inVm, tools: tools.value) { Text(note) }
    }
    .listRowBackground(Palette.panel)
    .task { await tools.load() }
  }

  private var tools: Cached<VmTools> { app.queries[VmsService.tools] }

  private var inVm: Bool { draft.runsInVm(among: app.dashboard?.projects) }

  @ViewBuilder
  private func script(_ scripts: Dashboard.Scripts) -> some View {
    if scripts.names.isEmpty, draft.script == nil {
      Section {
      } footer: {
        Text("Put a script in \(scripts.folder) to run it before the prompt.")
      }
    } else {
      Section {
        Picker("Script", selection: $draft.script) {
          Text("No script").tag(String?.none)
          ForEach(scripts.names, id: \.self) { Text($0).tag(Optional($0)) }
          if let missing = draft.script, !scripts.names.contains(missing) {
            Text("\(missing) (missing)").tag(Optional(missing))
          }
        }

        if draft.script != nil {
          Stepper(
            draft.scriptMinutes == 1 ? "Time limit 1 minute" : "Time limit \(draft.scriptMinutes) minutes",
            value: $draft.scriptMinutes, in: CronDraft.scriptMinutesRange)

          Toggle("Hide script output in the chat", isOn: $draft.hidesScriptOutput)
        }
      } footer: {
        Text(
          "Runs first, from \(scripts.folder). Its output goes before the prompt, and a run where it "
            + "prints nothing is skipped.")
      }
      .listRowBackground(Palette.panel)
    }
  }

  private var model: some View {
    Section {
      Button {
        pickingModel = true
      } label: {
        LabeledContent("Model", value: modelName)
      }
      .tint(Palette.text)

      if let option, draft.model != nil, !option.thinkingLevels.isEmpty {
        Picker("Thinking", selection: thinking(option)) {
          ForEach(option.thinkingLevels, id: \.self) { Text($0.rawValue.capitalized).tag($0) }
        }
      }

      Toggle("Fast mode", isOn: $draft.fast).disabled(option.map { $0.fast != true } ?? false)
    } footer: {
      Text(modelNote)
    }
    .listRowBackground(Palette.panel)
    .task { if app.catalog.models.isEmpty { await app.catalog.load() } }
    .sheet(isPresented: $pickingModel) { modelPicker }
  }

  private var modelNote: String {
    guard let model = draft.model else {
      return inVm ? VmWords.shared.cron.model : "Runs use your default model."
    }

    return VmModels.refusal(model.reference, listed: app.catalog.option(for: model.reference), inVm: inVm)
      ?? "Each run starts on this model."
  }

  private var modelPicker: some View {
    ModelPickerSheet(
      selected: draft.model?.reference,
      inVm: inVm,
      useDefault: { draft.model = nil },
      pickModel: { option in draft.choose(option) }
    )
  }

  private var option: ModelOption? {
    app.catalog.models.first { $0.provider == draft.model?.provider && $0.id == draft.model?.modelId }
  }

  private var modelName: String {
    guard let model = draft.model else { return "Default model" }

    return option?.shortName ?? model.modelId
  }

  private func thinking(_ option: ModelOption) -> Binding<ThinkingLevel> {
    Binding(
      get: { draft.thinking },
      set: { draft.choose(option, thinking: $0) })
  }
}
