import SwiftUI
import VisorKit

struct SplitChips: View {
  @Environment(AppModel.self) private var app
  let line: SplitLine
  let home: String?
  let chat: Bool
  let workflows: RunWorkflows?
  let stop: SplitStops?
  let members: [LinkMember]
  let places: SplitPlaces
  let change: (SplitLine) -> Void
  @State private var pickingModel = false

  var body: some View {
    WrappingRow(spacing: 6) {
      ChoiceChip(title: "Project", symbol: "folder", name: projectName) {
        Picker("Project", selection: placing(\.project)) {
          if !projects.contains(where: { $0.path == home }) { Text("This directory").tag(String?.none) }
          ForEach(projects) { Text($0.name).tag($0.path == home ? nil : Optional($0.path)) }
        }
      }

      ChoiceChip(title: "Workflow", symbol: "point.3.connected.trianglepath.dotted", name: workflowName) {
        Picker("Workflow", selection: placing(\.runsAs)) {
          Text("Project's workflow").tag(RunsAs.auto)
          Text("Chat").tag(RunsAs.chat)
          ForEach(workflows?.choices ?? []) { Text($0.name).tag(RunsAs.workflow($0.id)) }
        }
      }

      if let stop {
        ChoiceChip(title: "Stops after", symbol: "flag", name: "Stops after \(stop.name)") {
          Picker("Stops after", selection: Binding(get: { stop.at }, set: { set(\.stopsAfter, $0) })) {
            ForEach(stop.stages) { Text($0.name).tag($0.id) }
          }
        }
      }

      modelChip

      if let option, let thinking = line.model?.thinking {
        ThinkingChip(levels: option.thinkingLevels, level: thinking) { set(\.model, ChosenModel(option, thinking: $0)) }
      }

      if !members.isEmpty { instanceChip }
    }
    .buttonStyle(.plain)
  }

  private var modelChip: some View {
    Button {
      pickingModel = true
    } label: {
      if let model = line.model {
        ModelChipLabel(
          model: (model.provider, option.map(ComposerLook.chipName) ?? model.modelId), thinking: nil, open: pickingModel
        )
      } else {
        ChipFace(symbol: "cpu", name: "This conversation's model", open: pickingModel)
      }
    }
    .accessibilityLabel("Model")
    .anchoredPopover(isPresented: $pickingModel, arrowEdge: .top) {
      ModelPickerSheet(
        selected: line.model?.reference, useDefault: { set(\.model, nil) }, unsetName: "This conversation's model"
      ) { option in
        set(\.model, ChosenModel(option, thinking: line.model?.thinking ?? SplitLine.startingThinking))
      }
    }
  }

  private var instanceChip: some View {
    let chosen = members.first { $0.url == line.instance }

    return Menu {
      Toggle("This instance", isOn: runs(on: nil))

      ForEach(members) { member in
        let answer = RunTarget(member, answer: places.answer(member.url, on: line.project ?? home))

        Toggle(isOn: runs(on: member.url)) {
          Text(member.name)
          Text(answer.status)
        }
        .disabled(!answer.pickable)
      }
    } label: {
      if let chosen {
        HStack(spacing: 6) {
          InstanceBadge(instance: chosen, size: 16)
          Text(chosen.name).font(ChatFont.chip).foregroundStyle(Palette.muted).lineLimit(1)
          ChipChevron()
        }
        .chip()
      } else {
        ChipFace(symbol: "display", name: "This instance")
      }
    }
    .boardPopUp()
    .accessibilityLabel("Instance")
  }

  private var projects: [Project] { app.dashboard?.projects ?? [] }

  private var projectName: String {
    guard let path = line.project ?? home else { return "This directory" }

    return projects.first { $0.path == path }?.name ?? "This directory"
  }

  private var workflowName: String {
    switch line.runsAs {
    case .auto: "Project's workflow"
    case .chat: "Chat"
    case .workflow(let id): workflows?.name(of: id) ?? id
    }
  }

  private var option: ModelOption? {
    app.catalog.models.first { $0.provider == line.model?.provider && $0.id == line.model?.modelId }
  }

  private func runs(on instance: String?) -> Binding<Bool> {
    let place = placing(\.instance)

    return Binding(get: { place.wrappedValue == instance }, set: { _ in place.wrappedValue = instance })
  }

  private func placing<Value>(_ field: WritableKeyPath<SplitLine, Value>) -> Binding<Value> {
    Binding(
      get: { line[keyPath: field] },
      set: { value in
        var next = line

        next[keyPath: field] = value
        if chat { next.stopsAfter = nil }
        change(next)
      })
  }

  private func set<Value>(_ field: WritableKeyPath<SplitLine, Value>, _ value: Value) {
    var next = line

    next[keyPath: field] = value
    change(next)
  }
}

struct SplitStops {
  let stages: [TicketStage]
  let at: String
  let opensPullRequest: Bool

  var name: String { stages.first { $0.id == at }?.name ?? at }

  init?(_ line: SplitLine, workflow: RunWorkflows.Workflow?) {
    guard let workflow, let at = line.stopsAfter ?? workflow.defaultStop else { return nil }

    stages = workflow.stops
    self.at = at
    opensPullRequest = workflow.opensPullRequest(at)
  }
}
