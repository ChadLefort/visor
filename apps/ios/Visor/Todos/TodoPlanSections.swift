import SwiftUI
import VisorKit

struct TodoRepeatSection: View {
  @Binding var schedule: JSONValue?
  let due: Date
  let zone: TimeZone

  var body: some View {
    Section {
      #if os(macOS)
        DeskSegments(label: "Repeat", selection: kind, choices: kinds.map { ($0, $0.label) })
      #else
        Picker("Repeat", selection: kind) {
          ForEach(kinds, id: \.self) { Text($0.label).tag($0) }
        }
        .segmentedTabs(kind.wrappedValue)
      #endif

      if TodoRepeat(schedule) == .weekly { WeekdayPicker(days: days) }

      if let day = TodoRepeat.day(schedule) {
        Text("On day \(day), or the last day of shorter months.").font(.footnote).foregroundStyle(Palette.muted)
      }

      if let times {
        Text("At \(times) in \(zone.identifier.replacingOccurrences(of: "_", with: " ")).")
          .font(.footnote).foregroundStyle(Palette.muted)
      }
    } header: {
      #if os(macOS)
        Text("Repeat")
      #endif
    } footer: {
      Text("Completing an occurrence keeps it under Completed and adds the next one.")
    }
    .listRowBackground(Palette.panel)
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
    Section {
      Picker("Runs as", selection: runsAs) {
        Text(autoName).tag(RunsAs.auto)
        if !autoIsChat { Text("Chat").tag(RunsAs.chat) }
        ForEach(workflows) { Text($0.name).tag(RunsAs.workflow($0.id)) }
      }

      Button {
        pickingModel = true
      } label: {
        LabeledContent("Model", value: modelName)
          #if os(macOS)
            .contentShape(.rect)
          #endif
      }
      .tint(Palette.text)
      #if os(macOS)
        .buttonStyle(.plain)
        .anchoredPopover(isPresented: $pickingModel, arrowEdge: .trailing) { modelPicker }
      #endif

      if !instances.isEmpty { instancePicker }
    } header: {
      Text("When you press Start")
    } footer: {
      if let note = instanceNote { Text(note) }
    }
    .listRowBackground(Palette.panel)
    .task(id: links.project) {
      guard let project = links.project, app.group.link?.others.isEmpty == false else { return }

      await answers.load(app.client) { try await $0.runInstances(project: project) }
    }
    #if !os(macOS)
      .sheet(isPresented: $pickingModel) { modelPicker }
    #endif
  }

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
