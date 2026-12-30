import SwiftUI
import VisorKit

struct MacCronToggle: View {
  let label: String
  @Binding var isOn: Bool

  var body: some View {
    HStack(spacing: Space.md) {
      Text(label)
        .font(.desk(.row, weight: .medium))
        .foregroundStyle(Palette.text)

      Spacer(minLength: Space.sm)

      Toggle(label, isOn: $isOn)
        .labelsHidden()
        .toggleStyle(BoardSwitchStyle())
    }
  }
}

struct MacCronSchedulePanel: View {
  @Environment(AppModel.self) private var app
  @Binding var draft: CronDraft
  let discord: DiscordStatus?
  let disabled: Bool
  @State private var upcoming = Resource<[Date]>()

  var body: some View {
    ScrollView {
      VStack(alignment: .leading, spacing: Space.md) {
        if draft.editsSchedule {
          scheduleFields
        } else {
          VStack(alignment: .leading, spacing: Space.xxs) {
            heading("Schedule")
            Text("Change this schedule in Visor on the desktop.")
              .font(.desk(.caption))
              .foregroundStyle(Palette.muted)
          }
        }

        MacCronToggle(label: "Run on this schedule", isOn: $draft.enabled)

        runsField

        if discord?.connected == true || draft.discord != .off { discordField }

        vmField

        MacCronToggle(label: "Keep finished runs visible", isOn: $draft.keepFinishedRuns)

        MacCronToggle(label: "Show only the report", isOn: $draft.reportOnly)

        upcomingSection
      }
      .disabled(disabled)
      .padding(Space.xl)
      .frame(maxWidth: .infinity, alignment: .leading)
    }
    .scrollContentBackground(.hidden)
    .scrollEdgeFades()
    .frame(width: 400)
    .frame(maxHeight: .infinity)
    .onChange(of: draft.unit) {
      let range = intervalRange

      draft.every = min(max(draft.every, range.lowerBound), range.upperBound)
    }
    .task(id: draft.schedule) {
      guard draft.editsSchedule else { return }

      await upcoming.load(after: .milliseconds(300), app.client) {
        try await $0.upcomingRuns(draft.schedule, timeZone: draft.timeZone)
      }
    }
  }

  private var vmField: some View {
    let tools = app.queries[VmsService.tools]
    let inVm = draft.runsInVm(among: app.dashboard?.projects)

    return VStack(alignment: .leading, spacing: Space.xxs) {
      MacCronToggle(label: VmWords.shared.cron.label, isOn: Binding(get: { inVm }, set: { draft.inVm = $0 }))
        .disabled(tools.value?.missing != nil && !inVm)

      if let note = draft.vmNote(runsInVm: inVm, tools: tools.value) {
        Text(note)
          .font(.desk(.caption))
          .foregroundStyle(Palette.muted)
          .fixedSize(horizontal: false, vertical: true)
      }
    }
    .task { await tools.load() }
  }

  private var scheduleFields: some View {
    VStack(alignment: .leading, spacing: Space.md) {
      SheetField(label: "Repeats") {
        DeskSegments(
          label: "Repeats", selection: $draft.kind,
          choices: [(.once, "Once"), (.weekly, "Daily"), (.monthly, "Monthly"), (.interval, "Interval")]
        )
      }

      switch draft.kind {
      case .once:
        SheetField(label: "Date and time") {
          DateField(label: "Date and time", date: atBinding, earliest: .now)
        }

      case .weekly:
        daysField
        timesField

      case .monthly:
        SheetField(label: "Day of the month") {
          BoardStepper("Day of the month", value: $draft.day, in: CronDraft.monthDayRange) {
            Text("Day \(draft.day)").frame(minWidth: 52)
          }
          Text("Day \(CronDraft.monthDayRange.upperBound) runs on the last day of shorter months.")
            .font(.desk(.caption))
            .foregroundStyle(Palette.muted)
        }
        timesField

      case .interval:
        SheetField(label: "Every") {
          HStack(spacing: Space.sm) {
            BoardStepper("Every", value: $draft.every, in: intervalRange) { Text("\(draft.every)").frame(minWidth: 28) }

            DeskSegments(label: "Unit", selection: $draft.unit, choices: [(.minutes, "Minutes"), (.hours, "Hours")])
          }
        }
      }

      if draft.kind != .interval {
        Text("Times are in \(draft.timeZone.replacing("_", with: " ")).")
          .font(.desk(.caption))
          .foregroundStyle(Palette.muted)
      }
    }
  }

  private var daysField: some View {
    SheetField(label: "Days") {
      DayChips(days: $draft.days).accessibilityElement(children: .contain).accessibilityLabel("Days")
    }
  }

  private var timesField: some View {
    SheetField(label: draft.times.count == 1 ? "Time" : "Times") {
      VStack(alignment: .leading, spacing: Space.xs) {
        ForEach(draft.times.indices, id: \.self) { index in
          HStack(spacing: Space.xs) {
            HStack {
              ClockField(label: "Time \(index + 1)", time: timeBinding(index))
              Spacer(minLength: 0)
            }

            if draft.times.count > 1 {
              Button("Remove time \(index + 1)", systemImage: "xmark") {
                draft.removeTime(at: index)
              }
              .labelStyle(QuietIconLabel())
              .buttonStyle(QuietButtonStyle())
              .help("Remove time \(index + 1)")
            }
          }
        }

        if draft.times.count < CronDraft.maxTimes {
          Button("Add a time", systemImage: "plus") {
            let next = WallClock.text(WallClock.date(draft.times.last ?? "08:00").addingTimeInterval(3600))

            draft.times.append(next)
          }
          .font(.desk(.body, weight: .medium))
          .padding(.horizontal, Space.sm)
          .frame(height: 28)
          .buttonStyle(QuietButtonStyle())
        }
      }
    }
  }

  private var runsField: some View {
    SheetField(label: "Runs") {
      BoardPicker(
        title: "Runs", selection: $draft.reuseChat,
        choices: [
          (.new, "New chat each run"), (.today, "Continue today’s chat"), (.unresolved, "Continue until resolved"),
        ]
      )

      if draft.reuseChat == .unresolved {
        Text("A new chat starts once the last one is archived.")
          .font(.desk(.caption))
          .foregroundStyle(Palette.muted)
      }
    }
  }

  private var discordField: some View {
    let home = discord?.home == true || draft.discord == .channel

    return SheetField(label: "Post replies to Discord") {
      DeskSegments(
        label: "Post replies to Discord", selection: $draft.discord,
        choices: [(.off, "Off")] + (home ? [(.channel, "Home channel")] : []) + [(.dm, "DM")]
      )
    }
  }

  @ViewBuilder private var upcomingSection: some View {
    if !draft.enabled {
      Text("Off. It won't run until you turn it on.")
        .font(.desk(.caption))
        .foregroundStyle(Palette.muted)
    } else if let problem = upcoming.problem {
      Text(problem)
        .font(.desk(.caption))
        .foregroundStyle(Palette.muted)
    } else if let dates = upcoming.value {
      if dates.isEmpty {
        Text("Pick a time in the future.")
          .font(.desk(.caption))
          .foregroundStyle(Palette.muted)
      } else {
        VStack(alignment: .leading, spacing: 4) {
          heading("Next runs")

          VStack(alignment: .leading, spacing: 2) {
            ForEach(dates, id: \.self) { date in
              Text("• \(date.formatted(upcomingFormat))")
                .font(.desk(.caption).monospacedDigit())
                .foregroundStyle(Palette.muted)
            }
          }
        }
      }
    }
  }

  private func heading(_ text: String) -> some View {
    Text(text)
      .font(.desk(.body, weight: .medium))
      .foregroundStyle(Palette.text)
  }

  private var intervalRange: ClosedRange<Int> {
    draft.unit == .minutes ? CronDraft.minuteRange : CronDraft.hourRange
  }

  private var atBinding: Binding<Date> {
    Binding(
      get: { CronDraft.date(wallClock: draft.at, calendar: calendar) ?? .now },
      set: { draft.at = CronDraft.wallClock($0, calendar: calendar) }
    )
  }

  private func timeBinding(_ index: Int) -> Binding<Date> {
    Binding(
      get: { draft.times.indices.contains(index) ? WallClock.date(draft.times[index]) : .now },
      set: { if draft.times.indices.contains(index) { draft.times[index] = WallClock.text($0) } }
    )
  }

  private var calendar: Calendar { CronDraft.calendar(draft.timeZone) ?? .current }

  private var upcomingFormat: Date.FormatStyle {
    Date.FormatStyle(date: .abbreviated, time: .shortened, timeZone: TimeZone(identifier: draft.timeZone) ?? .current)
  }
}
