import SwiftUI
import VisorKit

struct CalendarRead {
  let window: DateInterval
  let agenda: [Occurrence]
  let problems: [String]
}

struct CalendarPage: View, Equatable {
  let scope: CalendarScope
  let period: DateInterval
  let events: CalendarDays
  let focus: Date
  let loading: Bool
  let open: (Occurrence) -> Void
  let pick: (Date, CalendarScope?) -> Void

  // oxlint-disable-next-line visor/comments
  // Pages skip the closures, which change with every redraw of the calendar, so a swipe redraws only the pages it changes.
  static func == (lhs: CalendarPage, rhs: CalendarPage) -> Bool {
    (lhs.scope, lhs.period, lhs.events, lhs.focus, lhs.loading) == (
      rhs.scope, rhs.period, rhs.events, rhs.focus, rhs.loading
    )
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

            pick(month.contains(today) ? today : month.start, .month)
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
  static func height(_ month: DateInterval) -> CGFloat { 26 + CGFloat(CalendarScope.rows(month)) * 48 }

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
        Color.clear.frame(width: Timeline.gutter(compact: true), height: 1)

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

      Timeline(days: days, events: events, hour: 44, compact: true, open: open)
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
      Timeline(days: [day], events: events, hour: 56, compact: false, open: open)
    }
    .padding(.horizontal, 12)
  }
}

private struct AllDayRow: View {
  let days: [Date]
  let events: CalendarDays
  let open: (Occurrence) -> Void

  var body: some View {
    let all = days.map { events.on($0).filter(\.allDay) }

    let compact = days.count > 1

    if all.contains(where: { !$0.isEmpty }) {
      HStack(alignment: .top, spacing: 2) {
        Text(compact ? "" : "all-day").font(.mono(9)).foregroundStyle(Palette.dim).lineLimit(1)
          .frame(width: Timeline.gutter(compact: compact) - 5, alignment: .trailing)
          .padding(.top, 3)
          .padding(.trailing, 3)

        ForEach(Array(all.enumerated()), id: \.offset) { _, dayEvents in
          VStack(spacing: 2) {
            ForEach(dayEvents.prefix(days.count == 1 ? 4 : 2)) { event in
              Button {
                open(event)
              } label: {
                Text(event.title).font(compact ? .system(size: 10, weight: .semibold) : .caption.weight(.semibold))
                  .lineLimit(1)
                  .foregroundStyle(Palette.bg)
                  .padding(.horizontal, compact ? 4 : 8)
                  .padding(.vertical, compact ? 2 : 4)
                  .frame(maxWidth: .infinity, alignment: .leading)
                  .background(EventRow.tint(event), in: .rect(cornerRadius: compact ? 4 : 6))
              }
              .buttonStyle(.plain)
              .accessibilityLabel("\(event.title), all day")
            }
          }
          .frame(maxWidth: .infinity)
        }
      }
      .padding(.vertical, 6)
    }
  }
}

private struct Timeline: View {
  static func gutter(compact: Bool) -> CGFloat { compact ? 28 : 40 }

  let days: [Date]
  let events: CalendarDays
  let hour: CGFloat
  let compact: Bool
  let open: (Occurrence) -> Void
  @State private var position = ScrollPosition()

  var body: some View {
    ScrollView {
      GeometryReader { geometry in
        let gutter = Self.gutter(compact: compact)
        let column = (geometry.size.width - gutter) / CGFloat(days.count)

        ZStack(alignment: .topLeading) {
          ForEach(Array(days.enumerated()), id: \.offset) { index, day in
            if isToday(day), days.count > 1 {
              Rectangle().fill(Palette.accent.opacity(0.06)).frame(width: column, height: hour * 24)
                .offset(x: gutter + CGFloat(index) * column)
            }

            if index > 0 {
              Rectangle().fill(Palette.borderSubtle.opacity(0.6)).frame(width: 1, height: hour * 24)
                .offset(x: gutter + CGFloat(index) * column)
            }
          }

          ForEach(0..<24, id: \.self) { hour in
            Rectangle().fill(Palette.borderSubtle).frame(height: 1)
              .offset(x: gutter, y: CGFloat(hour) * self.hour)
              .frame(width: geometry.size.width - gutter)

            Text(Self.label(hour)).font(.mono(compact ? 9 : 10)).foregroundStyle(Palette.dim)
              .frame(width: gutter - 5, height: 12, alignment: .trailing)
              .offset(y: CGFloat(hour) * self.hour - 6)
              .opacity(hour == 0 ? 0 : 1)
          }

          ForEach(Array(days.enumerated()), id: \.offset) { index, day in
            let placed = blocks(on: day)

            ForEach(placed, id: \.event.id) { block in
              // oxlint-disable-next-line visor/comments
              // A week's columns are too narrow to split, so overlapping events stack, each indented a little.
              let indent = compact ? CGFloat(block.lane) * 8 : 0
              let width = compact ? column - indent : column / CGFloat(block.of)

              Button {
                open(block.event)
              } label: {
                EventBlock(event: block.event, compact: compact)
              }
              .buttonStyle(.plain)
              .frame(width: max(width - 2, 4), height: max(block.height - 2, 20))
              .offset(
                x: gutter + CGFloat(index) * column + (compact ? indent : CGFloat(block.lane) * width) + 1, y: block.top
              )
            }

            if isToday(day) {
              let now = Self.offset(of: .now, from: day, hour: hour)
              let left = gutter + CGFloat(index) * column

              Rectangle().fill(Palette.red).frame(width: column, height: 2)
                .offset(x: left, y: now - 1)
                .accessibilityHidden(true)
              Circle().fill(Palette.red).frame(width: 8, height: 8)
                .offset(x: left - 4, y: now - 4)
                .accessibilityHidden(true)
            }
          }
        }
      }
      .frame(height: hour * 24)
    }
    .scrollPosition($position)
    .onAppear { position.scrollTo(y: CGFloat(firstHour) * hour - 10) }
  }

  private var firstHour: Int {
    let calendar = Calendar.current

    if days.contains(where: isToday) { return max(calendar.component(.hour, from: .now) - 1, 0) }

    let starts = days.flatMap { events.on($0) }.filter { !$0.allDay }
      .map { event in
        days.contains { calendar.isDate($0, inSameDayAs: event.start) }
          ? calendar.component(.hour, from: event.start) : 0
      }

    return min(starts.min() ?? 8, 8)
  }

  private struct Block {
    let event: Occurrence
    let top: CGFloat
    let height: CGFloat
    let lane: Int
    let of: Int
  }

  private func blocks(on day: Date) -> [Block] {
    let end = Calendar.current.date(byAdding: .day, value: 1, to: day) ?? day
    let timed = events.on(day).filter { !$0.allDay }
    let spans = timed.map { DateInterval(start: max($0.start, day), end: max(min($0.end, end), max($0.start, day))) }
    let lanes = CalendarScope.lanes(spans)

    return timed.indices.map { index in
      let top = Self.offset(of: spans[index].start, from: day, hour: hour)
      let bottom = Self.offset(of: spans[index].end, from: day, hour: hour)

      return Block(event: timed[index], top: top, height: bottom - top, lane: lanes[index].lane, of: lanes[index].of)
    }
  }

  private static func offset(of date: Date, from day: Date, hour: CGFloat) -> CGFloat {
    CGFloat(date.timeIntervalSince(day) / 3600) * hour
  }

  private static func label(_ hour: Int) -> String {
    let twelve = hour % 12 == 0 ? 12 : hour % 12

    return "\(twelve)\(hour < 12 ? "a" : "p")"
  }
}

private struct EventBlock: View {
  let event: Occurrence
  let compact: Bool

  var body: some View {
    let tint = EventRow.tint(event)

    Group {
      if compact {
        title.lineLimit(nil)
      } else {
        ViewThatFits(in: .vertical) {
          VStack(alignment: .leading, spacing: 1) {
            title
            detail
          }
          .lineLimit(2)

          ViewThatFits(in: .horizontal) {
            HStack(spacing: 6) {
              title.fixedSize()
              detail.fixedSize()
            }

            title
          }
          .lineLimit(1)
        }
      }
    }
    .padding(.leading, compact ? 5 : 9)
    .padding(.trailing, compact ? 2 : 6)
    .padding(.vertical, compact ? 2 : 3)
    .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
    .background(tint.opacity(0.24), in: .rect(cornerRadius: compact ? 4 : 8))
    .background(Palette.bg, in: .rect(cornerRadius: compact ? 4 : 8))
    .overlay {
      RoundedRectangle(cornerRadius: compact ? 4 : 8).strokeBorder(Palette.bg, lineWidth: compact ? 1 : 0)
    }
    .overlay(alignment: .leading) { Rectangle().fill(tint).frame(width: compact ? 2 : 3) }
    .clipShape(.rect(cornerRadius: compact ? 4 : 8))
    .accessibilityElement(children: .ignore)
    .accessibilityLabel("\(event.title), \(event.startTime)")
  }

  private var title: some View {
    Text(event.title).font(compact ? .system(size: 11, weight: .semibold) : .subheadline.weight(.semibold))
      .foregroundStyle(Palette.text)
  }

  private var detail: some View {
    Text([event.startTime, event.location].compactMap { $0 }.joined(separator: " · "))
      .font(.caption).foregroundStyle(Palette.muted)
  }
}
