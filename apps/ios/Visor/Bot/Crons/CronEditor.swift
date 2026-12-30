import SwiftUI
import VisorKit

struct CronEditor: View {
  @Environment(AppModel.self) private var app
  @Environment(\.dismiss) private var dismiss
  let cron: Cron?
  @State private var draft: CronDraft
  @State private var saving = false

  init(cron: Cron?) {
    self.cron = cron
    _draft = State(initialValue: CronDraft(cron))
  }

  var body: some View {
    NavigationStack {
      Form {
        Section {
          TextField("Name", text: $draft.name).font(.title3.weight(.medium))
          TextField("What should Visor do each time this runs?", text: $draft.prompt, axis: .vertical)
            .lineLimit(4...14)
        }
        .listRowBackground(Palette.panel)

        if draft.editsSchedule {
          CronScheduleSection(draft: $draft)
          UpcomingRuns(schedule: draft.schedule, timeZone: draft.timeZone, enabled: draft.enabled)
        } else {
          Section {
            Text(cron?.summary ?? "").foregroundStyle(Palette.muted)
          } header: {
            Text("Schedule")
          } footer: {
            Text("Change this schedule in Visor on the desktop.")
          }
          .listRowBackground(Palette.panel)
        }

        options
        CronRunOptions(draft: $draft)
      }
      .formStyle(.grouped)
      .toggleStyle(.switch)
      .scrollContentBackground(.hidden)
      .scrollEdgeFades()
      .navigationTitle(cron == nil ? "New cron" : "Edit cron")
      .inlineBarTitle()
      .toolbar {
        ToolbarItem(placement: .barClose) {
          DiscardButton(changed: changed) { Label("Close", systemImage: "xmark") }
        }
        ToolbarItem(placement: .barConfirm) {
          Button("Save", systemImage: "checkmark", action: save)
            .glassButton(prominent: true)
            .disabled(draft.problem() != nil || saving)
        }
      }
      .keepsChanges(changed, saving: saving)
    }
    .drawer([.large])
  }

  private var changed: Bool { draft != CronDraft(cron) }

  private var options: some View {
    Section {
      Toggle("Run on this schedule", isOn: $draft.enabled)

      Picker("Project", selection: $draft.project) {
        Text("None").tag(String?.none)
        ForEach(projects, id: \.self) { Text(ProjectGroups.repositoryName($0)).tag(Optional($0)) }
      }

      if let discord = app.dashboard?.discord, discord.connected || draft.discord != .off {
        Picker("Post replies to Discord", selection: $draft.discord) {
          Text("Off").tag(CronDraft.Discord.off)
          if discord.home == true || draft.discord == .channel { Text("Home channel").tag(CronDraft.Discord.channel) }
          Text("DM").tag(CronDraft.Discord.dm)
        }
      }

      Toggle("Keep finished runs visible", isOn: $draft.keepFinishedRuns)
      Toggle("Show only the report", isOn: $draft.reportOnly)
    } footer: {
      if let problem = draft.problem() { Text(problem).foregroundStyle(Palette.red) }
    }
    .listRowBackground(Palette.panel)
  }

  private var projects: [String] { draft.projects(among: app.dashboard?.projects ?? []) }

  private func save() {
    let body = draft.body(for: cron)

    saving = true

    Task {
      defer { saving = false }

      guard await app.attempt("Couldn't save the cron", { try await $0.saveCron(cron, body) }) != nil else { return }

      dismiss()
    }
  }
}

private struct CronScheduleSection: View {
  @Binding var draft: CronDraft

  var body: some View {
    Section {
      Picker("Repeats", selection: $draft.kind) {
        ForEach(CronDraft.Kind.allCases, id: \.self) { Text(Self.label($0)).tag($0) }
      }
      .segmentedTabs(draft.kind)

      switch draft.kind {
      case .once:
        DatePicker("Date and time", selection: at, in: Date.now...)
      case .weekly:
        WeekdayPicker(days: $draft.days)
        CronTimes(draft: $draft)
      case .monthly:
        Stepper("Day \(draft.day) of the month", value: $draft.day, in: CronDraft.monthDayRange)
        CronTimes(draft: $draft)
      case .interval:
        Stepper(every, value: $draft.every, in: range)
        Picker("Unit", selection: $draft.unit) {
          ForEach(CronSchedule.Unit.allCases, id: \.self) { Text($0.rawValue.capitalized).tag($0) }
        }
        .segmentedTabs(draft.unit)
      }
    } header: {
      Text("Schedule")
    } footer: {
      Text(footer)
    }
    .listRowBackground(Palette.panel)
    .onChange(of: draft.unit) { draft.every = min(max(draft.every, range.lowerBound), range.upperBound) }
  }

  private static func label(_ kind: CronDraft.Kind) -> String {
    switch kind {
    case .once: "Once"
    case .weekly: "Daily"
    case .monthly: "Monthly"
    case .interval: "Interval"
    }
  }

  private var range: ClosedRange<Int> { draft.unit == .minutes ? CronDraft.minuteRange : CronDraft.hourRange }

  private var every: String {
    let unit = draft.unit.rawValue

    return "Every \(draft.every) \(draft.every == 1 ? String(unit.dropLast()) : unit)"
  }

  private var at: Binding<Date> {
    Binding(
      get: { CronDraft.date(wallClock: draft.at) ?? .now },
      set: { draft.at = CronDraft.wallClock($0) })
  }

  private var footer: String {
    let zone =
      draft.timeZone == TimeZone.current.identifier ? nil : draft.timeZone.replacingOccurrences(of: "_", with: " ")

    return switch draft.kind {
    case .interval: ""
    case .monthly:
      [
        "Day \(CronDraft.monthDayRange.upperBound) runs on the last day of shorter months.",
        zone.map { "Times are in \($0)." },
      ]
      .compactMap { $0 }.joined(separator: " ")
    case .once, .weekly: zone.map { "Times are in \($0)." } ?? ""
    }
  }
}

private struct UpcomingRuns: View {
  @Environment(AppModel.self) private var app
  let schedule: CronSchedule
  let timeZone: String
  let enabled: Bool
  @State private var runs = Resource<[Date]>()

  var body: some View {
    Section("Next runs") {
      if !enabled {
        Text("Off. It won't run until you turn it on.").foregroundStyle(Palette.muted)
      } else if let problem = runs.problem {
        Text(problem).foregroundStyle(Palette.muted)
      } else if let upcoming = runs.value {
        if upcoming.isEmpty { Text("Pick a time in the future.").foregroundStyle(Palette.muted) }

        ForEach(upcoming, id: \.self) { Text($0.formatted(format)).foregroundStyle(Palette.text) }
      }
    }
    .listRowBackground(Palette.panel)
    .task(id: schedule) {
      await runs.load(after: .milliseconds(300), app.client) {
        try await $0.upcomingRuns(schedule, timeZone: timeZone)
      }
    }
  }

  private var format: Date.FormatStyle {
    Date.FormatStyle(date: .abbreviated, time: .shortened, timeZone: TimeZone(identifier: timeZone) ?? .current)
  }
}

private struct CronTimes: View {
  @Binding var draft: CronDraft

  var body: some View {
    ForEach(draft.times.indices, id: \.self) { index in
      HStack {
        DatePicker("Time \(index + 1)", selection: time(index), displayedComponents: .hourAndMinute)

        if draft.times.count > 1 {
          Button("Remove time \(index + 1)", systemImage: "minus.circle.fill") { draft.removeTime(at: index) }
            .labelStyle(.iconOnly)
            .foregroundStyle(Palette.red)
            .buttonStyle(.plain)
            .hint("Remove time \(index + 1)")
        }
      }
    }

    if draft.times.count < CronDraft.maxTimes {
      Button("Add a time", systemImage: "plus") {
        draft.times.append(WallClock.text(WallClock.date(draft.times.last ?? "08:00").addingTimeInterval(3600)))
      }
    }
  }

  private func time(_ index: Int) -> Binding<Date> {
    Binding(
      get: { draft.times.indices.contains(index) ? WallClock.date(draft.times[index]) : .now },
      set: { if draft.times.indices.contains(index) { draft.times[index] = WallClock.text($0) } })
  }
}
