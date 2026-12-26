import SwiftUI
import VisorKit

struct CalendarPage: View, Equatable {
  let scope: CalendarScope
  let period: DateInterval
  let events: CalendarDays
  let focus: Date
  let open: (Occurrence) -> Void
  let pick: (Date, CalendarScope?) -> Void

  // oxlint-disable-next-line visor/comments -- SwiftUI redraws a view whose equality changes
  // Pages skip the closures, which change with every redraw of the calendar, so a swipe redraws only the pages it changes.
  static func == (lhs: CalendarPage, rhs: CalendarPage) -> Bool {
    (lhs.scope, lhs.period, lhs.events, lhs.focus) == (rhs.scope, rhs.period, rhs.events, rhs.focus)
  }

  var body: some View {
    switch scope {
    case .year: YearGrid(year: period, events: events, pick: pick)
    case .month: MonthGrid(month: period, events: events, focus: focus, pick: pick)
    case .week: WeekTimeline(week: period, events: events, open: open, pick: pick)
    case .day: DayTimeline(day: period.start, events: events, open: open)
    }
  }
}

private func isToday(_ day: Date) -> Bool { Calendar.current.isDateInToday(day) }

private struct YearGrid: View {
  let year: DateInterval
  let events: CalendarDays
  let pick: (Date, CalendarScope?) -> Void

  var body: some View {
    let busy = events.busy

    ScrollView {
      LazyVGrid(columns: Array(repeating: GridItem(.flexible(), spacing: 14, alignment: .top), count: 3), spacing: 18) {
        ForEach(CalendarScope.months(in: year), id: \.start) { month in
          Button {
            let today = Calendar.current.startOfDay(for: .now)

            pick(month.holds(today) ? today : month.start, .month)
          } label: {
            MiniMonth(month: month, busy: busy)
          }
          .buttonStyle(.plain)
          .accessibilityLabel(month.start.formatted(.dateTime.month(.wide).year()))
        }
      }
      .padding(16)
    }
  }
}

private struct MiniMonth: View {
  let month: DateInterval
  let busy: Set<Date>

  var body: some View {
    let current = month.holds(.now)

    VStack(alignment: .leading, spacing: 6) {
      Text(month.start.formatted(.dateTime.month(.abbreviated)))
        .font(.subheadline.weight(.semibold))
        .foregroundStyle(current ? Palette.accent : Palette.text)

      LazyVGrid(columns: Array(repeating: GridItem(.flexible(), spacing: 0), count: 7), spacing: 2) {
        ForEach(CalendarScope.grid(month), id: \.self) { day in
          let inside = month.holds(day)
          let today = inside && isToday(day)

          Text(inside ? day.formatted(.dateTime.day()) : "")
            .font(.mono(10, weight: today || busy.contains(day) ? .bold : .regular))
            .foregroundStyle(today ? Palette.onAccent : busy.contains(day) ? Palette.text : Palette.dim)
            .frame(maxWidth: .infinity, minHeight: 15)
            .background(today ? Palette.accent : .clear, in: .capsule)
        }
      }
    }
    .contentShape(.rect)
  }
}

struct MonthGrid: View {
  static let tallest = height(rows: 6)

  static func height(_ month: DateInterval) -> CGFloat { height(rows: CalendarScope.rows(month)) }

  private static func height(rows: Int) -> CGFloat { 26 + CGFloat(rows) * 48 }

  let month: DateInterval
  let events: CalendarDays
  let focus: Date
  let pick: (Date, CalendarScope?) -> Void

  var body: some View {
    VStack(spacing: 4) {
      HStack(spacing: 0) {
        ForEach(Array(CalendarScope.weekdays().enumerated()), id: \.offset) { _, weekday in
          Text(weekday).font(.caption2).foregroundStyle(Palette.dim).frame(maxWidth: .infinity)
        }
      }
      .accessibilityHidden(true)

      LazyVGrid(columns: Array(repeating: GridItem(.flexible(), spacing: 0), count: 7), spacing: 4) {
        ForEach(CalendarScope.grid(month), id: \.self) { day in cell(day) }
      }
    }
    .padding(.horizontal, 8)
    .padding(.top, 4)
    .padding(.bottom, 8)
    .frame(maxHeight: .infinity, alignment: .top)
  }

  private func cell(_ day: Date) -> some View {
    let chosen = Calendar.current.isDate(day, inSameDayAs: focus)
    let today = isToday(day)
    let tints = events.on(day).map(EventRow.tint).reduce(into: [Color]()) { if !$0.contains($1) { $0.append($1) } }
      .prefix(3)
    let ink = month.holds(day) ? Palette.text : Palette.dim

    return Button {
      pick(day, chosen ? .day : nil)
    } label: {
      VStack(spacing: 3) {
        Text(day.formatted(.dateTime.day())).font(.mono(16, weight: chosen || today ? .bold : .regular))
          .foregroundStyle(chosen ? Palette.onAccent : today ? Palette.accent : ink)
          .frame(width: 36, height: 36)
          .background(chosen ? Palette.accent : .clear, in: .circle)

        HStack(spacing: 3) {
          ForEach(Array(tints.enumerated()), id: \.offset) { _, tint in
            Circle().fill(tint).frame(width: 5, height: 5)
          }
        }
        .frame(height: 5)
      }
      .frame(maxWidth: .infinity)
      .contentShape(.rect)
    }
    .buttonStyle(.plain)
    .accessibilityLabel(day.formatted(date: .complete, time: .omitted))
    .accessibilityValue(tints.isEmpty ? "" : "Has events")
    .accessibilityHint(chosen ? "Opens the day" : "")
    .accessibilityAddTraits(chosen ? .isSelected : [])
  }
}

private struct WeekTimeline: View {
  let week: DateInterval
  let events: CalendarDays
  let open: (Occurrence) -> Void
  let pick: (Date, CalendarScope?) -> Void

  var body: some View {
    let days = CalendarScope.days(in: week)

    VStack(spacing: 0) {
      HStack(spacing: 0) {
        Color.clear.frame(width: HourTimeline.gutter(compact: true), height: 1)

        ForEach(days, id: \.self) { day in
          Button {
            pick(day, .day)
          } label: {
            VStack(spacing: 2) {
              Text(day.formatted(.dateTime.weekday(.narrow))).font(.caption2).foregroundStyle(Palette.dim)
              Text(day.formatted(.dateTime.day())).font(.mono(14, weight: isToday(day) ? .bold : .regular))
                .foregroundStyle(isToday(day) ? Palette.onAccent : Palette.text)
                .frame(width: 30, height: 30)
                .background(isToday(day) ? Palette.accent : .clear, in: .circle)
            }
            .frame(maxWidth: .infinity)
          }
          .buttonStyle(.plain)
          .accessibilityLabel(day.formatted(date: .complete, time: .omitted))
        }
      }
      .padding(.top, 2)

      AllDayRow(days: days, events: events, open: open)

      HourTimeline(days: days, events: events, hour: 44, compact: true, open: open)
    }
    .padding(.horizontal, 8)
  }
}

private struct DayTimeline: View {
  let day: Date
  let events: CalendarDays
  let open: (Occurrence) -> Void

  var body: some View {
    VStack(spacing: 0) {
      AllDayRow(days: [day], events: events, open: open)
      HourTimeline(days: [day], events: events, hour: 56, compact: false, open: open)
    }
    .padding(.horizontal, 12)
  }
}
