import SwiftUI
import VisorKit

struct TodoRepeatSection: View {
  @Binding var schedule: JSONValue?
  let due: Date
  let zone: TimeZone

  var body: some View {
    #if os(macOS)
      EventPanelRow("repeat") {
        VStack(alignment: .leading, spacing: Space.xs) {
          EventPanelField("Repeat") {
            BoardPicker(title: "Repeat", selection: kind, choices: kinds.map { ($0, $0.label) })
          }

          Group {
            details

            if TodoRepeat(schedule) != .never { Text(Self.note) }
          }
          .font(.system(size: 12.5))
          .foregroundStyle(Palette.muted)
          .fixedSize(horizontal: false, vertical: true)
        }
      }
    #else
      Section {
        Picker("Repeat", selection: kind) {
          ForEach(kinds, id: \.self) { Text($0.label).tag($0) }
        }
        .segmentedTabs(kind.wrappedValue)

        details.font(.footnote).foregroundStyle(Palette.muted)
      } footer: {
        Text(Self.note)
      }
      .listRowBackground(Palette.panel)
    #endif
  }

  private static let note = "Completing an occurrence keeps it under Completed and adds the next one."

  @ViewBuilder private var details: some View {
    if TodoRepeat(schedule) == .weekly { WeekdayPicker(days: days) }

    if let day = TodoRepeat.day(schedule) { Text("On day \(day), or the last day of shorter months.") }

    if let times { Text("At \(times) in \(zone.identifier.replacingOccurrences(of: "_", with: " ")).") }
  }

  private var kinds: [TodoRepeat] { TodoRepeat.offered + (TodoRepeat(schedule) == .custom ? [.custom] : []) }

  private var kind: Binding<TodoRepeat> {
    Binding(
      get: { TodoRepeat(schedule) },
      set: { schedule = $0.schedule(due: due, zone: zone, current: schedule) })
  }

  private var days: Binding<Set<Int>> {
    Binding(
      get: { TodoRepeat.days(schedule) },
      set: { if !$0.isEmpty { schedule = TodoRepeat.on($0, schedule) } })
  }

  private var times: String? {
    let times = TodoRepeat.times(schedule)

    guard !times.isEmpty else { return nil }

    return times.map { WallClock.date($0).formatted(date: .omitted, time: .shortened) }.joined(separator: ", ")
  }
}

struct TodoStartSection: View {
  @Environment(AppModel.self) private var app
  @Binding var start: JSONValue?
  let links: TodoLinks
  let workflows: [WorkflowName]
  @State private var pickingModel = false
  @State private var answers = Resource<RunInstances>()

  var body: some View {
    choices
      .task(id: links.project) {
        guard let project = links.project, app.group.link?.others.isEmpty == false else { return }

        await answers.load(app.client) { try await $0.runInstances(project: project) }
      }
      #if !os(macOS)
        .sheet(isPresented: $pickingModel) { modelPicker }
      #endif
  }

  #if os(macOS)
    private var choices: some View {
      EventPanelRow("play") {
        VStack(alignment: .leading, spacing: Space.xs) {
          EventPanelField("Runs as") { BoardPicker(title: "Runs as", selection: runsAs, choices: runChoices) }

          EventPanelField("Model") {
            Button {
              pickingModel = true
            } label: {
              PopUpLabel { Text(modelName) }
            }
            .buttonStyle(.plain)
            .accessibilityLabel("Model: \(modelName)")
            .anchoredPopover(isPresented: $pickingModel, arrowEdge: .leading) { modelPicker }
          }

          if !instances.isEmpty {
            EventPanelField("Runs on") {
              Menu {
                instancePicker.pickerStyle(.inline).labelsHidden()
              } label: {
                PopUpLabel { Text(instances.first { $0.url == instance.wrappedValue }?.name ?? "This instance") }
              }
              .boardPopUp()
              .accessibilityLabel("Runs on")
            }
          }

          if let note = instanceNote {
            Text(note).font(.system(size: 12.5)).foregroundStyle(Palette.muted)
              .fixedSize(horizontal: false, vertical: true)
          }
        }
      }
    }
  #else
    private var choices: some View {
      Section {
        Picker("Runs as", selection: runsAs) {
          ForEach(runChoices, id: \.value) { Text($0.name).tag($0.value) }
        }

        Button {
          pickingModel = true
        } label: {
          LabeledContent("Model", value: modelName)
        }
        .tint(Palette.text)

        if !instances.isEmpty { instancePicker }
      } header: {
        Text("When you press Start")
      } footer: {
        if let note = instanceNote { Text(note) }
      }
      .listRowBackground(Palette.panel)
    }
  #endif

  private var modelPicker: some View {
    ModelPickerSheet(
      selected: model, useDefault: { start = TodoStartModel.applied(nil, to: start) },
      pickModel: { start = TodoStartModel.applied(ModelReference($0), to: start) }
    )
  }

  private var instancePicker: some View {
    Picker("Runs on", selection: instance) {
      Text("This instance").tag(String?.none)
      ForEach(instances) { choice in
        VStack(alignment: .leading) {
          Text(choice.name)
          Text(choice.status)
        }
        .tag(Optional(choice.url))
        .selectionDisabled(!choice.pickable)
      }
    }
    .disabled(!syncsTodos && TodoStartInstance.of(start) == nil)
  }

  private var syncsTodos: Bool { app.group.link?.sync?.todos == true }

  private var instances: [TodoInstanceChoice] {
    TodoInstanceChoice.all(
      link: app.group.link, answers: links.project == nil ? nil : answers.value?.instances,
      chosen: TodoStartInstance.of(start))
  }

  private var instanceNote: String? {
    if let gone = instances.first(where: { !$0.linked }) {
      return "\(gone.name) isn't linked any more."
    }

    return instances.isEmpty || syncsTodos ? nil : "Turn on Sync todos in Settings to run it on another instance."
  }

  private var instance: Binding<String?> {
    Binding(get: { TodoStartInstance.of(start) }, set: { start = TodoStartInstance.applied($0, to: start) })
  }

  private var runChoices: [(value: RunsAs, name: String)] {
    [(.auto, autoName)] + (autoIsChat ? [] : [(.chat, "Chat")]) + workflows.map { (.workflow($0.id), $0.name) }
  }

  private var autoIsChat: Bool { links.ticket == nil && links.project == nil }

  private var autoName: String {
    if links.ticket != nil { return "Ticket's workflow" }

    return links.project == nil ? "Chat" : "Project's workflow"
  }

  private var runsAs: Binding<RunsAs> {
    Binding(get: { RunsAs(start, autoIsChat: autoIsChat) }, set: { start = $0.applied(to: start) })
  }

  private var model: ModelReference? { TodoStartModel.of(start) }

  private var modelName: String {
    guard let model else { return "Default model" }

    return app.catalog.models.first { ModelReference($0) == model }?.shortName ?? model.modelId
  }
}
