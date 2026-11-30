import SwiftUI
import VisorKit

struct CalendarRead {
  let window: DateInterval
  let agenda: [Occurrence]
  let problems: [String]
}

struct CalendarPage: View {
  let scope: CalendarScope
  let period: DateInterval
  let read: CalendarRead?
  let loading: Bool
  let problems: [String]
  let focus: Date
  let pick: (Date) -> Void
  let open: (Occurrence) -> Void

  var body: some View {
    let agenda = read?.agenda ?? []

    List {
      if scope == .month {
        Section { MonthGrid(month: period, agenda: agenda, focus: focus, pick: pick) }
          .listRowBackground(Color.clear)
          .listRowInsets(EdgeInsets(top: 4, leading: 8, bottom: 4, trailing: 8))
      }

      ForEach(problems, id: \.self) { problem in
        Label(problem, systemImage: "exclamationmark.triangle").font(.subheadline).foregroundStyle(Palette.yellow)
          .listRowBackground(Palette.panel)
      }

      ForEach(Array(days.enumerated()), id: \.element) { index, day in
        DaySection(day: day, events: agenda.filter { $0.on(day) }, ghost: loading ? index : nil, open: open)
      }
    }
    .listScreen()
  }

  private var days: [Date] { scope == .month ? [focus] : CalendarScope.days(in: period) }
}

private struct DaySection: View {
  let day: Date
  let events: [Occurrence]
  let ghost: Int?
  let open: (Occurrence) -> Void

  var body: some View {
    Section {
      if let ghost, let event = GhostSamples.events.first {
        EventRow(event: event)
          .ghostRow(ghost, label: "Loading the calendar")
      } else if events.isEmpty {
        Text("Nothing on").font(.subheadline).foregroundStyle(Palette.dim)
      } else {
        ForEach(events) { event in
          Button {
            open(event)
          } label: {
            EventRow(event: event)
          }
        }
      }
    } header: {
      Text(DayHeading.of(day)).foregroundStyle(Calendar.current.isDateInToday(day) ? Palette.accent : Palette.muted)
    }
    .listRowBackground(Palette.panel)
  }
}

private struct MonthGrid: View {
  let month: DateInterval
  let agenda: [Occurrence]
  let focus: Date
  let pick: (Date) -> Void

  var body: some View {
    LazyVGrid(columns: Array(repeating: GridItem(.flexible(), spacing: 0), count: 7), spacing: 4) {
      ForEach(Array(CalendarScope.weekdays().enumerated()), id: \.offset) { _, weekday in
        Text(weekday).font(.caption2).foregroundStyle(Palette.dim).accessibilityHidden(true)
      }

      ForEach(CalendarScope.grid(month), id: \.self) { day in
        cell(day)
      }
    }
  }

  private func cell(_ day: Date) -> some View {
    let chosen = Calendar.current.isDate(day, inSameDayAs: focus)
    let today = Calendar.current.isDateInToday(day)
    let busy = agenda.contains { $0.on(day) }
    let ink = month.start <= day && day < month.end ? Palette.text : Palette.dim

    return Button {
      pick(day)
    } label: {
      VStack(spacing: 3) {
        Text(day.formatted(.dateTime.day())).font(.mono(16, weight: chosen || today ? .bold : .regular))
          .foregroundStyle(chosen ? Palette.onAccent : today ? Palette.accent : ink)
          .frame(width: 36, height: 36)
          .background(chosen ? Palette.accent : .clear, in: .circle)
        Circle().fill(busy ? Palette.accent : .clear).frame(width: 5, height: 5)
      }
      .frame(maxWidth: .infinity)
      .contentShape(.rect)
    }
    .buttonStyle(.plain)
    .accessibilityLabel(day.formatted(date: .complete, time: .omitted))
    .accessibilityValue(busy ? "Has events" : "")
    .accessibilityAddTraits(chosen ? .isSelected : [])
  }
}
