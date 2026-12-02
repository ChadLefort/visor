import SwiftUI
import VisorKit

struct TodoRepeatSection: View {
  @Binding var schedule: JSONValue?
  let due: Date
  let zone: TimeZone

  var body: some View {
    Section {
      Picker("Repeat", selection: kind) {
        ForEach(kinds, id: \.self) { Text($0.label).tag($0) }
      }
      .pickerStyle(.segmented)

      if TodoRepeat(schedule) == .weekly { WeekdayPicker(days: days) }

      if let day = TodoRepeat.day(schedule) {
        Text("On day \(day), or the last day of shorter months.").font(.footnote).foregroundStyle(Palette.muted)
      }

      if let times {
        Text("At \(times) in \(zone.identifier.replacingOccurrences(of: "_", with: " ")).")
          .font(.footnote).foregroundStyle(Palette.muted)
      }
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

  var body: some View {
    Section {
      Picker("Runs as", selection: runsAs) {
        Text(autoName).tag(TodoRunsAs.auto)
        if !autoIsChat { Text("Chat").tag(TodoRunsAs.chat) }
        ForEach(workflows) { Text($0.name).tag(TodoRunsAs.workflow($0.id)) }
      }

      Button {
        pickingModel = true
      } label: {
        LabeledContent("Model", value: modelName)
      }
      .tint(Palette.text)
    } header: {
      Text("When you press Start")
    }
    .listRowBackground(Palette.panel)
    .sheet(isPresented: $pickingModel) {
      ModelPickerSheet(selected: model, useDefault: { start = TodoStartModel.applied(nil, to: start) }) {
        start = TodoStartModel.applied(ModelReference($0), to: start)
      }
    }
  }

  private var autoIsChat: Bool { links.ticket == nil && links.project == nil }

  private var autoName: String {
    if links.ticket != nil { return "Ticket's workflow" }

    return links.project == nil ? "Chat" : "Project's workflow"
  }

  private var runsAs: Binding<TodoRunsAs> {
    Binding(get: { TodoRunsAs(start, autoIsChat: autoIsChat) }, set: { start = $0.applied(to: start) })
  }

  private var model: ModelReference? { TodoStartModel.of(start) }

  private var modelName: String {
    guard let model else { return "Default model" }

    return app.catalog.models.first { ModelReference($0) == model }?.shortName ?? model.modelId
  }
}
