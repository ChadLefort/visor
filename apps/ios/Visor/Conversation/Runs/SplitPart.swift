import SwiftUI
import VisorKit

struct SplitPartRow<Choices: View>: View {
  let line: SplitLine
  let removable: Bool
  let edit: () -> Void
  let remove: () -> Void
  @ViewBuilder let choices: Choices

  var body: some View {
    VStack(alignment: .leading, spacing: 8) {
      HStack(spacing: 8) {
        Button(action: edit) {
          Text(line.title).font(.body.weight(.semibold)).foregroundStyle(Palette.text).lineLimit(2)
            .frame(maxWidth: .infinity, alignment: .leading)
        }
        .buttonStyle(.plain)

        Button("Remove \(line.title)", systemImage: "xmark", action: remove)
          .labelStyle(.iconOnly)
          .foregroundStyle(Palette.dim)
          .frame(width: 32, height: 32)
          .disabled(!removable)
          .hint("Remove \(line.title)")
      }

      WrappingRow(spacing: 6) {
        Button(action: edit) {
          HStack(spacing: 4) {
            Text("Brief")
            Image(systemName: "chevron.right").font(.caption2.weight(.semibold))
          }
          .splitChip()
        }
        .buttonStyle(.plain)

        choices
      }
    }
    .padding(EdgeInsets(top: 12, leading: 14, bottom: 10, trailing: 12))
    .background(Palette.panelLight, in: .rect(cornerRadius: 20))
  }
}

struct SplitLineChoices: View {
  @Environment(AppModel.self) private var app
  @Environment(ConversationModel.self) private var model
  let editing: SplitLineEditing
  let stop: SplitStop?
  let places: SplitPlaces
  @State private var pickingModel = false

  var body: some View {
    Menu {
      editing.projectPicker
    } label: {
      SplitChipLabel(symbol: "folder", text: editing.projectName)
    }

    Menu {
      editing.workflowPicker
    } label: {
      SplitChipLabel(symbol: "arrow.triangle.branch", text: editing.workflowName)
    }

    if let stop { stopChip(stop) }

    Button {
      pickingModel = true
    } label: {
      SplitChipLabel(symbol: "cpu", text: modelName)
    }
    .buttonStyle(.plain)
    .choiceSheet(isPresented: $pickingModel) {
      ModelPickerSheet(
        selected: line.model?.reference,
        useDefault: { editing.set(\.model, nil) }, unsetName: "This conversation's model"
      ) { option in
        editing.set(\.model, ChosenModel(option, thinking: thinking))
      }
    }

    if let option, line.model != nil, option.thinkingLevels.count > 1 {
      Menu {
        Picker(
          "Thinking",
          selection: Binding(get: { thinking }, set: { editing.set(\.model, ChosenModel(option, thinking: $0)) })
        ) {
          ForEach(option.thinkingLevels, id: \.self) { Text($0.rawValue.capitalized).tag($0) }
        }
      } label: {
        SplitChipLabel(symbol: "brain", text: thinking.rawValue.capitalized)
      }
    }

    if !members.isEmpty || line.instance != nil { instanceChoice }
  }

  private var line: SplitLine { editing.line }
  private var members: [LinkMember] { model.runPlaces(in: app) }

  private var instanceName: String {
    guard let instance = line.instance else { return "This instance" }

    return members.first { $0.url == instance }?.name ?? URL(string: instance)?.host() ?? instance
  }

  private var instanceChoice: some View {
    Menu {
      editing.instanceToggles(members, places: places)
    } label: {
      SplitChipLabel(symbol: "desktopcomputer", text: instanceName)
    }
    .accessibilityLabel("Instance")
    .accessibilityValue(instanceName)
  }

  private var option: ModelOption? {
    app.catalog.models.first { $0.provider == line.model?.provider && $0.id == line.model?.modelId }
  }

  private var thinking: ThinkingLevel { line.model?.thinking ?? SplitLine.startingThinking }

  private var modelName: String {
    guard let model = line.model else { return "This conversation's model" }

    return option?.shortName ?? model.modelId
  }

  @ViewBuilder
  private func stopChip(_ stop: SplitStop) -> some View {
    if let stages = stop.stages, !stages.isEmpty {
      Menu {
        Picker(
          "Stops after", selection: Binding(get: { line.stopsAfter ?? "" }, set: { editing.set(\.stopsAfter, $0) })
        ) {
          ForEach(stages) { Text($0.name).tag($0.id) }
        }
      } label: {
        Text(stop.label).splitChip(accent: true)
      }
    } else {
      Text(stop.label).splitChip(accent: true)
    }
  }
}

private struct SplitChipLabel: View {
  let symbol: String
  let text: String

  var body: some View {
    HStack(spacing: 5) {
      Image(systemName: symbol).font(.caption2.weight(.semibold))
      Text(text).lineLimit(1)
      Image(systemName: "chevron.down").font(.caption2.weight(.semibold))
    }
    .splitChip()
  }
}

struct SplitStop {
  let stages: [TicketStage]?
  let label: String

  init(_ line: SplitLine, stages: [TicketStage]?) {
    self.stages = stages

    if let id = line.stopsAfter {
      label = "Stops after \(stages?.first { $0.id == id }?.name ?? id.capitalized)"
    } else {
      label = "Default stop"
    }
  }
}

struct PartEdit: Identifiable {
  let line: String?
  var title: String
  var brief: String

  var id: String { line ?? "" }
}

struct PartEditor: View {
  @State var edit: PartEdit
  let save: (PartEdit) -> Void
  private let dismiss = DetailDismiss()

  var body: some View {
    NavigationStack {
      form
        .navigationTitle(title)
        .inlineBarTitle()
        .toolbar {
          ToolbarItem(placement: .cancellationAction) { Button("Cancel") { dismiss() } }
          ToolbarItem(placement: .confirmationAction) { saveButton }
        }
    }
    .drawer()
  }

  private var title: String { edit.line == nil ? "New part" : "Edit part" }

  private var form: some View {
    Form {
      TextField("Title", text: $edit.title)
      TextField("What it does", text: $edit.brief, axis: .vertical).lineLimit(4...14)
    }
    .scrollContentBackground(.hidden)
    .scrollEdgeFades()
  }

  private var saveButton: some View {
    Button(edit.line == nil ? "Add" : "Save") {
      save(PartEdit(line: edit.line, title: trimmed(edit.title), brief: trimmed(edit.brief)))
      dismiss()
    }
    .disabled(trimmed(edit.title).isEmpty || trimmed(edit.brief).isEmpty)
  }

  private func trimmed(_ text: String) -> String { text.trimmingCharacters(in: .whitespacesAndNewlines) }
}

extension View {
  fileprivate func splitChip(accent: Bool = false) -> some View {
    font(.footnote)
      .foregroundStyle(accent ? Palette.accent : Palette.muted)
      .padding(.horizontal, 10)
      .frame(height: 30)
      .background(accent ? Palette.accentSoft : Palette.panel, in: .capsule)
  }
}
