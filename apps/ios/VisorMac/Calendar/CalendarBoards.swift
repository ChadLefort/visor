import SwiftUI
import VisorKit

private func isToday(_ day: Date) -> Bool { Calendar.current.isDateInToday(day) }

extension Occurrence {
  fileprivate static func listed(_ a: Occurrence, _ b: Occurrence) -> Bool {
    if a.allDay != b.allDay { return a.allDay }

    if !a.allDay, a.start != b.start { return a.start < b.start }

    return a.title.localizedStandardCompare(b.title) == .orderedAscending
  }
}

struct MonthBoard: View {
  let month: DateInterval
  let events: CalendarDays
  let calendars: [CalendarInfo]
  let loading: Bool
  @Binding var day: Date
  let open: (Occurrence) -> Void
  let create: (Date) -> Void

  private static let number: CGFloat = 30
  private static let chip: CGFloat = 20
  private static let between: CGFloat = 2
  private static let named: CGFloat = 90
  @State private var width: CGFloat = 0

  var body: some View {
    let grid = CalendarScope.grid(month, calendar: .desk)
    let weeks = stride(from: 0, to: grid.count, by: 7).map { Array(grid[$0..<min($0 + 7, grid.count)]) }

    VStack(spacing: 0) {
      HStack(spacing: 0) {
        ForEach(
          Array(CalendarScope.weekdays(calendar: .desk, short: width / 7 >= Self.named).enumerated()), id: \.offset
        ) {
          _, weekday in
          Text(weekday.uppercased()).font(.system(size: 12, weight: .semibold)).tracking(0.5)
            .foregroundStyle(Palette.dim)
            .frame(maxWidth: .infinity, alignment: .leading)
            .padding(.horizontal, Space.sm)
        }
      }
      .padding(.vertical, Space.xs)
      .accessibilityHidden(true)
      .onGeometryChange(for: CGFloat.self) {
        $0.size.width
      } action: {
        width = $0
      }

      GeometryReader { geometry in
        let height = geometry.size.height / CGFloat(max(weeks.count, 1))
        let column = geometry.size.width / 7
        let fits = max(
          0, Int((height - Space.xxs - Space.xs - Self.number + Self.between) / (Self.chip + Self.between)))

        VStack(spacing: 0) {
          ForEach(weeks, id: \.first) { week in
            HStack(spacing: 0) {
              ForEach(week, id: \.self) { date in cell(date, fits: fits).frame(width: column, height: height) }
            }
          }
        }
      }
    }
    .overlay { RoundedRectangle(cornerRadius: Space.groupRadius).strokeBorder(Palette.borderSubtle) }
    .clipShape(.rect(cornerRadius: Space.groupRadius))
  }

  private func cell(_ date: Date, fits: Int) -> some View {
    let entries = events.on(date).sorted(by: Occurrence.listed)
    let shown = min(entries.count, fits)
    let chosen = Calendar.current.isDate(date, inSameDayAs: day)
    let inside = month.holds(date)

    return VStack(alignment: .leading, spacing: Self.between) {
      HStack {
        Text(date.formatted(.dateTime.day()))
          .font(.system(size: 13, weight: isToday(date) ? .bold : .regular))
          .foregroundStyle(isToday(date) ? Palette.onAccent : inside ? Palette.text : Palette.dim)
          .frame(minWidth: 24, minHeight: 24)
          .background(isToday(date) ? Palette.accent : .clear, in: .capsule)

        Spacer(minLength: 0)

        if entries.count > shown {
          Text("+\(entries.count - shown) more").font(.system(size: 12)).foregroundStyle(Palette.muted).lineLimit(1)
        }
      }
      .frame(height: Self.number)

      if loading, inside {
        ghostChips(date, fits: fits)
      }

      ForEach(entries.prefix(shown)) { event in
        Button {
          open(event)
        } label: {
          EventChip(
            event: event, mark: calendars.first { $0.key == event.calendarKey }?.style?.mark,
            continues: event.start < Calendar.current.startOfDay(for: date))
        }
        .buttonStyle(.plain)
        .opacity(inside ? 1 : 0.55)
        .eventMenu(event, open: open)
      }

      Spacer(minLength: 0)
    }
    .padding(.horizontal, Space.xs)
    .padding(.top, Space.xxs)
    .padding(.bottom, Space.xs)
    .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
    .background(isToday(date) ? Palette.accentSoft : .clear)
    .overlay { if chosen { Rectangle().strokeBorder(Palette.accent.opacity(0.6), lineWidth: 2) } }
    .overlay(alignment: .top) { Rectangle().fill(Palette.borderSubtle).frame(height: 1) }
    .overlay(alignment: .trailing) { Rectangle().fill(Palette.borderSubtle).frame(width: 1) }
    .contentShape(.rect)
    .onTapGesture { day = date }
    .contextMenu { Button("New event on \(date.formatted(.dateTime.month().day()))") { create(date) } }
    .accessibilityElement(children: .contain)
    .accessibilityLabel(date.formatted(date: .complete, time: .omitted))
    .accessibilityAddTraits(chosen ? .isSelected : [])
  }

  private func ghostChips(_ date: Date, fits: Int) -> some View {
    let number = Calendar.current.component(.day, from: date)
    let week = Calendar.current.component(.weekOfMonth, from: date)

    return ForEach(Array(GhostSamples.events.prefix(min(fits, number % 3)).enumerated()), id: \.offset) {
      index, event in
      EventChip(event: event, mark: nil, continues: false)
        .ghost(week, label: number == 1 && index == 0 ? "Loading the calendar" : nil)
    }
  }
}

private struct EventChip: View {
  let event: Occurrence
  let mark: CalendarIcon?
  let continues: Bool

  var body: some View {
    let tint = EventRow.tint(event)

    HStack(spacing: 5) {
      switch event.source {
      case .home, .google:
        Image(systemName: (mark ?? .calendar).symbol).font(.system(size: 10.5)).foregroundStyle(tint)
          .frame(width: 12)
      case .visor, .planned:
        Circle().fill(tint).frame(width: 6, height: 6)
      }
      if !event.allDay, let time = ChipTime.text(event.start, continues: continues, in: .current) {
        Text(time).foregroundStyle(Palette.text).monospacedDigit().fixedSize()
      }
      Text(event.title).foregroundStyle(Palette.text).lineLimit(1)
    }
    .font(.system(size: 12))
    .padding(.horizontal, 6)
    .frame(maxWidth: .infinity, minHeight: 20, alignment: .leading)
    .background(tint.opacity(0.12), in: .rect(cornerRadius: 4))
    .help("\(event.startTime) · \(event.title) · \(event.calendarName)")
  }
}

struct WeekBoard: View {
  let week: DateInterval
  let events: CalendarDays
  let loading: Bool
  private static let hour: CGFloat = 48
  @Binding var day: Date
  let open: (Occurrence) -> Void

  var body: some View {
    let days = CalendarScope.days(in: week)

    VStack(spacing: 0) {
      HStack(spacing: 0) {
        Color.clear.frame(width: HourTimeline.gutter(compact: false), height: 0)

        ForEach(days, id: \.self) { date in
          let chosen = Calendar.current.isDate(date, inSameDayAs: day)

          Button {
            day = date
          } label: {
            VStack(spacing: 2) {
              Text(date.formatted(.dateTime.weekday(.abbreviated))).font(.caption).foregroundStyle(Palette.dim)
              Text(date.formatted(.dateTime.day())).font(.title3.weight(isToday(date) ? .bold : .regular))
                .foregroundStyle(isToday(date) ? Palette.onAccent : Palette.text)
                .frame(width: 34, height: 34)
                .background(isToday(date) ? Palette.accent : chosen ? Palette.accentSoft : .clear, in: .circle)
            }
            .frame(maxWidth: .infinity)
            .padding(.vertical, 6)
          }
          .buttonStyle(.plain)
          .accessibilityLabel(date.formatted(date: .complete, time: .omitted))
          .accessibilityAddTraits(chosen ? .isSelected : [])
        }
      }

      WeekAllDay(days: days, events: events, open: open)
      Divider().overlay(Palette.borderSubtle)
      GeometryReader { space in
        HourTimeline(
          days: days, events: loading ? GhostSamples.week(days) : events,
          hour: max(Self.hour, (space.size.height / 24).rounded(.down)), compact: false, ghosted: loading, open: open)
      }
    }
    .padding(.horizontal, Space.sm)
    .overlay { RoundedRectangle(cornerRadius: Space.groupRadius).strokeBorder(Palette.borderSubtle) }
  }
}

extension GhostSamples {
  fileprivate static func week(_ days: [Date]) -> CalendarDays {
    let stamp = ISO8601DateFormatter()

    stamp.formatOptions = [.withInternetDateTime, .withFractionalSeconds]

    let events = days.enumerated().filter { !Calendar.current.isDateInWeekend($0.element) }.flatMap { index, day in
      [9 + index % 3, 13 + index % 4].prefix(index.isMultiple(of: 2) ? 2 : 1).map { hour in
        let start = Calendar.current.date(byAdding: .hour, value: hour, to: day) ?? day
        let end = start.addingTimeInterval(3600)

        return
          #"{"id":"ghost-\#(index)-\#(hour)","title":"\#(line(index + hour))","body":"","location":"Office","time":{"kind":"timed","start":"\#(stamp.string(from: start))","end":"\#(stamp.string(from: end))"},"revision":1}"#
      }
    }

    return CalendarDays(
      decode(#"{"events":[\#(events.joined(separator: ","))],"home":[]}"#, as: CalendarSources.self).map {
        Occurrence.all($0)
      }
        ?? [])
  }
}

struct AgendaList: View {
  let period: DateInterval
  let events: CalendarDays
  let calendars: [CalendarInfo]
  let loading: Bool
  let open: (Occurrence) -> Void
  let create: (Date) -> Void
  @State private var cursor: String?

  private static let dateColumn: CGFloat = 200

  var body: some View {
    let days = CalendarScope.days(in: period)

    List(selection: $cursor) {
      if !loading && days.allSatisfy({ events.on($0).isEmpty }) {
        Text("Nothing planned for these \(days.count) days.")
          .font(.system(size: 14))
          .foregroundStyle(Palette.muted)
          .padding(.vertical, Space.sm)
          .agendaRow(last: false)
          .selectionDisabled()
      }

      ForEach(days, id: \.self) { date in
        let entries = events.on(date)

        if loading, let sample = GhostSamples.events.first {
          day(date, first: true) {
            DayEntryRow(event: sample, mark: nil).ghostRow(0, label: "Loading the calendar")
          }
          .agendaRow(last: true)
          .selectionDisabled()
        } else if entries.isEmpty {
          day(date, first: true) {
            Text("Nothing scheduled.").font(.system(size: 14)).foregroundStyle(Palette.dim)
              .frame(minHeight: 56, alignment: .leading)
          }
          .agendaRow(last: true)
          .selectionDisabled()
        } else {
          ForEach(entries.map { AgendaEntry(day: date, event: $0) }) { entry in
            let event = entry.event

            day(date, first: event.id == entries.first?.id) {
              DayEntryRow(event: event, mark: calendars.first { $0.key == event.calendarKey }?.style?.mark)
                .padding(.horizontal, Space.sm)
                .padding(.vertical, Space.xs)
                .rowHighlight(chosen: cursor == entry.id)
                .contentShape(.rect)
                .onTapGesture {
                  cursor = entry.id
                  open(event)
                }
                .accessibilityAddTraits(.isButton)
                .accessibilityAction(.default) { open(event) }
                .eventMenu(event, open: open)
            }
            .agendaRow(last: event.id == entries.last?.id)
            .tag(entry.id)
          }
        }
      }
    }
    .listStyle(.plain)
    .scrollContentBackground(.hidden)
    .scrollEdgeFades()
    .listSelectionHidden()
    .onKeyPress(.return) {
      guard
        let event = days.lazy.flatMap({ day in events.on(day).map { AgendaEntry(day: day, event: $0) } })
          .first(where: { $0.id == cursor })?.event
      else { return .ignored }

      open(event)

      return .handled
    }
  }

  private func day(_ date: Date, first: Bool, @ViewBuilder entry: () -> some View) -> some View {
    HStack(alignment: .top, spacing: Space.md) {
      VStack(alignment: .leading, spacing: Space.xxs) {
        if isToday(date) { Text("Today").font(.system(size: 14, weight: .medium)).foregroundStyle(Palette.teal) }
        Text(date.formatted(.dateTime.weekday(.wide).month(.wide).day())).font(.system(size: 18, weight: .bold))
          .foregroundStyle(Palette.text)
      }
      .padding(.vertical, Space.sm)
      .frame(width: Self.dateColumn, alignment: .leading)
      .opacity(first ? 1 : 0)
      .accessibilityHidden(!first)
      .contextMenu { Button("New event on \(date.formatted(.dateTime.month().day()))") { create(date) } }

      entry().frame(maxWidth: .infinity, alignment: .leading)
        .overlay(alignment: .top) { if !first { Rectangle().fill(Palette.borderSubtle).frame(height: 1) } }
    }
  }
}

// oxlint-disable-next-line visor/comments -- a List row's identity must be unique; a multi-day event repeats its id
/// An event on one day of the agenda: an event spanning days shows under each, and a List needs each row's id once.
private struct AgendaEntry: Identifiable {
  let day: Date
  let event: Occurrence

  var id: String { "\(day.timeIntervalSinceReferenceDate)-\(event.id)" }
}

extension View {
  fileprivate func agendaRow(last: Bool) -> some View {
    padding(.horizontal, Space.xxs)
      .overlay(alignment: .bottom) { if last { Rectangle().fill(Palette.borderSubtle).frame(height: 1) } }
      .listRowInsets(EdgeInsets())
      .listRowBackground(Color.clear)
      .listRowSeparator(.hidden)
  }
}

struct CalendarDayList: View {
  static func width(in calendar: CGFloat) -> CGFloat { min(280, max(200, (calendar * 0.27).rounded())) }

  let day: Date
  let events: [Occurrence]
  let calendars: [CalendarInfo]
  let loading: Bool
  let open: (Occurrence) -> Void
  let create: (Date) -> Void

  var body: some View {
    ScrollView {
      VStack(alignment: .leading, spacing: Space.sm) {
        VStack(alignment: .leading, spacing: Space.xxs) {
          if isToday(day) { Text("Today").font(.system(size: 14, weight: .medium)).foregroundStyle(Palette.teal) }
          Text(day.formatted(.dateTime.weekday(.wide).month(.wide).day())).font(.system(size: 18, weight: .semibold))
            .foregroundStyle(Palette.text)
        }

        CalendarEntries(events: events, calendars: calendars, loading: loading, open: open)
      }
      .padding(.vertical, Space.xs)
    }
    .scrollBounceBehavior(.basedOnSize)
    .scrollEdgeFades()
    .contextMenu { Button("New event") { create(day) } }
  }
}

private struct CalendarEntries: View {
  let events: [Occurrence]
  let calendars: [CalendarInfo]
  let loading: Bool
  let open: (Occurrence) -> Void

  var body: some View {
    VStack(alignment: .leading, spacing: 0) {
      if loading, let sample = GhostSamples.events.first {
        DayEntryRow(event: sample, mark: nil).ghostRow(0, label: "Loading the calendar")
      } else if events.isEmpty {
        Text("Nothing scheduled.").font(.system(size: 14)).foregroundStyle(Palette.dim).padding(.vertical, Space.sm)
      }

      ForEach(events.sorted(by: Occurrence.listed)) { event in
        Button {
          open(event)
        } label: {
          DayEntryRow(event: event, mark: calendars.first { $0.key == event.calendarKey }?.style?.mark)
            .padding(.horizontal, Space.sm)
            .padding(.vertical, Space.xs)
        }
        .buttonStyle(HoverRowStyle())
        .overlay(alignment: .top) {
          if event.id != events.first?.id { Rectangle().fill(Palette.borderSubtle).frame(height: 1) }
        }
        .eventMenu(event, open: open)
      }
    }
    .padding(.horizontal, -Space.sm)
    .frame(maxWidth: .infinity, alignment: .leading)
  }
}

private struct DayEntryRow: View {
  let event: Occurrence
  let mark: CalendarIcon?

  var body: some View {
    HStack(spacing: Space.sm) {
      Image(systemName: symbol).font(.system(size: 15)).foregroundStyle(EventRow.tint(event))
        .frame(width: 16, height: 16)

      VStack(alignment: .leading, spacing: 6) {
        Text(event.title).font(.system(size: 16, weight: .medium)).foregroundStyle(Palette.text).lineLimit(2)
          .frame(minHeight: 25)
        Text(meta).font(.system(size: 14)).foregroundStyle(Palette.muted).lineLimit(1)
      }

      Spacer(minLength: 0)
    }
    .padding(.vertical, 14)
    .frame(minHeight: 56)
    .help(event.title)
  }

  private var symbol: String {
    switch event.source {
    case .visor, .home, .google: (mark ?? .calendar).symbol
    case .planned(.todo, _): "checkmark.square"
    case .planned(.snoozed, _): "alarm"
    case .planned(.run, _): "clock"
    }
  }

  private var meta: String {
    let calendar: String? =
      if case .visor = event.source { event.location == nil ? "Event" : nil } else {
        event.calendarName
      }

    return [event.startTime, calendar, event.location].compactMap { $0 }.joined(separator: " · ")
  }
}

extension View {
  fileprivate func eventMenu(_ event: Occurrence, open: @escaping (Occurrence) -> Void) -> some View {
    modifier(EventMenu(event: event, open: open))
  }
}

private struct EventMenu: ViewModifier {
  @Environment(AppModel.self) private var app
  @Environment(CalendarFeed.self) private var feed
  let event: Occurrence
  let open: (Occurrence) -> Void
  @State private var deleting = false

  func body(content: Content) -> some View {
    content
      .itemActions {
        Button("Open", systemImage: "arrow.up.forward.app") { open(event) }

        if case .visor = event.source {
          Divider()
          Button("Delete", systemImage: "trash", role: .destructive) { deleting = true }
        }
      } preview: {
        EventPreview(event: event)
      }
      .eventDeletion(event, isPresented: $deleting) { Task { await feed.load(app.queries) } }
  }
}

private struct EventPreview: View {
  let event: Occurrence

  var body: some View {
    HStack(alignment: .top, spacing: Space.sm) {
      RoundedRectangle(cornerRadius: 2).fill(EventRow.tint(event)).frame(width: 4)

      VStack(alignment: .leading, spacing: Space.xxs) {
        Text(event.title).font(.system(size: 15, weight: .semibold)).foregroundStyle(Palette.text)
        Text(when).font(.system(size: 12)).foregroundStyle(Palette.muted)
        Text([event.calendarName, event.location].compactMap { $0 }.joined(separator: " · "))
          .font(.system(size: 12)).foregroundStyle(Palette.dim)

        if let notes = event.notes {
          Text(notes).font(.system(size: 13)).foregroundStyle(Palette.muted).lineLimit(6).padding(.top, Space.xxs)
        }
      }
    }
    .fixedSize(horizontal: false, vertical: true)
  }

  private var when: String {
    let day = event.start.formatted(.dateTime.weekday(.wide).month(.wide).day())

    guard !event.allDay else { return "\(day), all day" }

    return "\(day), \(event.start.formatted(date: .omitted, time: .shortened)) to "
      + event.end.formatted(date: .omitted, time: .shortened)
  }
}

private struct WeekAllDay: View {
  let days: [Date]
  let events: CalendarDays
  let open: (Occurrence) -> Void

  private static let shown = 2

  var body: some View {
    let all = days.map { events.on($0).filter(\.allDay) }

    if all.contains(where: { !$0.isEmpty }) {
      HStack(alignment: .top, spacing: 0) {
        Text("All day").font(.system(size: 11)).foregroundStyle(Palette.dim).lineLimit(1)
          .frame(width: HourTimeline.gutter(compact: false), alignment: .leading)
          .padding(.top, 5)

        ForEach(Array(all.enumerated()), id: \.offset) { _, day in
          VStack(spacing: Space.xxs) {
            ForEach(day.prefix(Self.shown)) { event in
              Button {
                open(event)
              } label: {
                HStack(spacing: 6) {
                  RoundedRectangle(cornerRadius: 1.5).fill(EventRow.tint(event)).frame(width: 3)
                  Text(event.title).font(.system(size: 12, weight: .medium)).foregroundStyle(Palette.text)
                    .lineLimit(1)
                  Spacer(minLength: 0)
                }
                .padding(.vertical, 4)
                .padding(.leading, 4)
                .frame(height: 24)
                .background(EventRow.tint(event).opacity(0.16), in: .rect(cornerRadius: 6))
              }
              .buttonStyle(.plain)
              .help(event.title)
              .accessibilityLabel("\(event.title), all day")
            }

            if day.count > Self.shown {
              Text("+\(day.count - Self.shown) more").font(.system(size: 11)).foregroundStyle(Palette.muted)
                .frame(maxWidth: .infinity, alignment: .leading)
            }
          }
          .padding(.horizontal, 2)
          .frame(maxWidth: .infinity)
        }
      }
      .padding(.vertical, Space.xs)
    }
  }
}
