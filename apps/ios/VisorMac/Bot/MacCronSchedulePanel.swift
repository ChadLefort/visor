import SwiftUI
import VisorKit

struct MacCronSchedulePanel: View {
  @Environment(AppModel.self) private var app
  @Binding var draft: CronDraft
  let discord: DiscordSettings.Status?
  let disabled: Bool
  @State private var upcoming = Resource<[Date]>()

  var body: some View {
    ScrollView {
      VStack(alignment: .leading, spacing: Space.md) {
        if draft.editsSchedule {
          scheduleFields
        } else {
          VStack(alignment: .leading, spacing: Space.xxs) {
            sectionLabel("Schedule")
            Text("Change this schedule in Visor on the desktop.")
              .font(.system(size: 12.5))
              .foregroundStyle(Palette.muted)
          }
        }

        toggleRow("Run on this schedule", isOn: $draft.enabled)

        runsField

        if let discord, discord.connected || draft.discord != .off {
          discordField(discord)
        } else if draft.discord != .off {
          discordField(nil)
        }

        MacCronVmField(draft: $draft, disabled: disabled)

        toggleRow("Keep finished runs visible", isOn: $draft.keepFinishedRuns)

        upcomingSection
      }
      .padding(Space.xl)
      .frame(maxWidth: .infinity, alignment: .leading)
    }
    .scrollContentBackground(.hidden)
    .scrollEdgeFades()
    .frame(width: 356)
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

  private var scheduleFields: some View {
    VStack(alignment: .leading, spacing: Space.md) {
      VStack(alignment: .leading, spacing: Space.xs) {
        sectionLabel("Repeats")

        Picker("Repeats", selection: $draft.kind) {
          Text("Once").tag(CronDraft.Kind.once)
          Text("Daily").tag(CronDraft.Kind.weekly)
          Text("Monthly").tag(CronDraft.Kind.monthly)
          Text("Interval").tag(CronDraft.Kind.interval)
        }
        .pickerStyle(.segmented)
        .labelsHidden()
        .disabled(disabled)
      }

      switch draft.kind {
      case .once:
        VStack(alignment: .leading, spacing: Space.xs) {
          sectionLabel("Date and time")
          DatePicker(
            "Date and time", selection: atBinding, in: Date.now..., displayedComponents: [.date, .hourAndMinute]
          )
          .labelsHidden()
          .disabled(disabled)
        }

      case .weekly:
        daysField
        timesField

      case .monthly:
        VStack(alignment: .leading, spacing: Space.xs) {
          sectionLabel("Day of the month")
          Stepper("Day \(draft.day)", value: $draft.day, in: CronDraft.monthDayRange)
            .font(.system(size: 13.5).monospacedDigit())
            .disabled(disabled)
          Text("Day \(CronDraft.monthDayRange.upperBound) runs on the last day of shorter months.")
            .font(.system(size: 12))
            .foregroundStyle(Palette.muted)
        }
        timesField

      case .interval:
        VStack(alignment: .leading, spacing: Space.xs) {
          sectionLabel("Every")

          HStack(spacing: Space.sm) {
            Stepper("\(draft.every)", value: $draft.every, in: intervalRange)
              .font(.system(size: 13.5).monospacedDigit())
              .fixedSize()
              .disabled(disabled)

            Picker("Unit", selection: $draft.unit) {
              Text("Minutes").tag(CronSchedule.Unit.minutes)
              Text("Hours").tag(CronSchedule.Unit.hours)
            }
            .pickerStyle(.segmented)
            .labelsHidden()
            .disabled(disabled)
          }
        }
      }

      if draft.kind != .interval {
        Text("Times are in \(draft.timeZone.replacing("_", with: " ")).")
          .font(.system(size: 12.5))
          .foregroundStyle(Palette.muted)
      }
    }
  }

  private var daysField: some View {
    let order = [1, 2, 3, 4, 5, 6, 0]
    let labels = Calendar.current.shortWeekdaySymbols

    return VStack(alignment: .leading, spacing: Space.xs) {
      sectionLabel("Days")

      HStack(spacing: 4) {
        ForEach(order, id: \.self) { day in
          let on = draft.days.contains(day)

          Button {
            if on { draft.days.remove(day) } else { draft.days.insert(day) }
          } label: {
            Text(labels[day])
              .font(.system(size: 12, weight: .medium))
              .frame(maxWidth: .infinity, minHeight: 28)
              .foregroundStyle(on ? Palette.text : Palette.muted)
              .background(
                on ? Palette.accentSoft : Palette.bg,
                in: RoundedRectangle(cornerRadius: 7, style: .continuous)
              )
              .overlay {
                RoundedRectangle(cornerRadius: 7, style: .continuous)
                  .strokeBorder(on ? Palette.accent : Palette.border)
              }
          }
          .buttonStyle(.plain)
          .disabled(disabled)
          .accessibilityLabel(Calendar.current.weekdaySymbols[day])
          .accessibilityAddTraits(on ? .isSelected : [])
        }
      }
    }
  }

  private var timesField: some View {
    VStack(alignment: .leading, spacing: Space.xs) {
      sectionLabel(draft.times.count == 1 ? "Time" : "Times")

      VStack(alignment: .leading, spacing: Space.xs) {
        ForEach(draft.times.indices, id: \.self) { index in
          HStack(spacing: Space.xs) {
            HStack {
              ClockField(label: "Time \(index + 1)", time: timeBinding(index))
                .disabled(disabled)
              Spacer(minLength: 0)
            }

            if draft.times.count > 1 {
              Button("Remove time \(index + 1)", systemImage: "xmark") {
                draft.times.remove(at: index)
              }
              .labelStyle(QuietIconLabel())
              .buttonStyle(QuietButtonStyle())
              .disabled(disabled)
              .help("Remove time \(index + 1)")
            }
          }
        }

        if draft.times.count < CronDraft.maxTimes {
          Button("Add a time", systemImage: "plus") {
            let next = WallClock.text(WallClock.date(draft.times.last ?? "08:00").addingTimeInterval(3600))

            draft.times.append(next)
          }
          .font(.system(size: 13, weight: .medium))
          .padding(.horizontal, Space.sm)
          .frame(height: 28)
          .buttonStyle(QuietButtonStyle())
          .disabled(disabled)
        }
      }
    }
  }

  private var runsField: some View {
    VStack(alignment: .leading, spacing: Space.xs) {
      sectionLabel("Runs")

      Picker("Runs", selection: $draft.reuseChat) {
        Text("New chat each run").tag(CronDraft.ReuseChat.new)
        Text("Continue today’s chat").tag(CronDraft.ReuseChat.today)
        Text("Continue until resolved").tag(CronDraft.ReuseChat.unresolved)
      }
      .pickerStyle(.radioGroup)
      .labelsHidden()
      .disabled(disabled)

      if draft.reuseChat == .unresolved {
        Text("A new chat starts once the last one is archived.")
          .font(.system(size: 12))
          .foregroundStyle(Palette.muted)
      }
    }
  }

  private func discordField(_ status: DiscordSettings.Status?) -> some View {
    VStack(alignment: .leading, spacing: Space.xs) {
      sectionLabel("Post replies to Discord")

      Picker("Post replies to Discord", selection: $draft.discord) {
        Text("Off").tag(CronDraft.Discord.off)
        if status?.home == true || draft.discord == .channel {
          Text("Home channel").tag(CronDraft.Discord.channel)
        }
        Text("DM").tag(CronDraft.Discord.dm)
      }
      .pickerStyle(.segmented)
      .labelsHidden()
      .disabled(disabled)
    }
  }

  @ViewBuilder private var upcomingSection: some View {
    if !draft.enabled {
      Text("Off. It won't run until you turn it on.")
        .font(.system(size: 12.5))
        .foregroundStyle(Palette.muted)
    } else if let problem = upcoming.problem {
      Text(problem)
        .font(.system(size: 12.5))
        .foregroundStyle(Palette.muted)
    } else if let dates = upcoming.value {
      if dates.isEmpty {
        Text("Pick a time in the future.")
          .font(.system(size: 12.5))
          .foregroundStyle(Palette.muted)
      } else {
        VStack(alignment: .leading, spacing: 4) {
          sectionLabel("Next runs")

          VStack(alignment: .leading, spacing: 2) {
            ForEach(dates, id: \.self) { date in
              Text("• \(date.formatted(upcomingFormat))")
                .font(.system(size: 12.5).monospacedDigit())
                .foregroundStyle(Palette.muted)
            }
          }
        }
      }
    }
  }

  private func toggleRow(_ label: String, isOn: Binding<Bool>) -> some View {
    HStack(spacing: Space.md) {
      Text(label)
        .font(.system(size: 13.5, weight: .medium))
        .foregroundStyle(Palette.text)

      Spacer(minLength: Space.sm)

      Toggle(label, isOn: isOn)
        .labelsHidden()
        .toggleStyle(BoardSwitchStyle())
        .disabled(disabled)
    }
  }

  private func sectionLabel(_ text: String) -> some View {
    Text(text)
      .font(.system(size: 13, weight: .medium))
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
