import SwiftUI
import VisorKit

struct CalendarView: View {
  @Environment(AppModel.self) private var app
  @AppStorage(AppPreferences.calendarScope) private var scope = CalendarScope.week
  @State private var reading = Resource<CalendarRead>()
  @State private var page: Int? = 0
  @State private var selected = Calendar.current.startOfDay(for: .now)
  @State private var showing: Occurrence?
  @State private var creating = false

  private static let pages = -1000...1000

  var body: some View {
    VStack(spacing: 0) {
      CalendarBar(
        scope: $scope, title: scope.title(shown), showsToday: page == 0 && isToday(selected),
        step: step, today: showToday
      )
      .padding(.horizontal, 16)
      .padding(.vertical, 6)

      pager
    }
    .screenBackground()
    .navigationTitle("Calendar")
    .toolbarTitleDisplayMode(.inline)
    .paletteButton()
    .toolbar {
      ToolbarItem(placement: .topBarTrailing) {
        Button("New event", systemImage: "plus") { creating = true }
      }
    }
    .task(id: scope.window(around: shown.start)) { await load() }
    .onChange(of: page) { selected = focus(in: shown) }
    .onChange(of: scope) { page = scope.offset(from: today, to: selected) }
    .sheet(item: $showing) { EventSheet(event: $0) { Task { await load() } }.failureAlert() }
    .sheet(isPresented: $creating) {
      EventEditor(event: nil, day: selected) { Task { await load() } }.failureAlert()
    }
  }

  private var pager: some View {
    ScrollView(.horizontal) {
      LazyHStack(spacing: 0) {
        ForEach(Self.pages, id: \.self) { offset in
          let period = period(offset)

          CalendarPage(
            scope: scope, period: period, read: reading.value, loading: !covers(period) && reading.problem == nil,
            problems: problems, focus: focus(in: period), pick: pick
          ) { showing = $0 }
          .refreshable { await load() }
          .containerRelativeFrame([.horizontal, .vertical])
        }
      }
      .scrollTargetLayout()
    }
    .scrollTargetBehavior(.paging)
    .scrollPosition(id: $page)
    .scrollIndicators(.hidden)
  }

  private var today: Date { Calendar.current.startOfDay(for: .now) }

  private var shown: DateInterval { period(page ?? 0) }

  private var problems: [String] { reading.problem.map { [$0] } ?? reading.value?.problems ?? [] }

  private func period(_ offset: Int) -> DateInterval { scope.period(offset, from: today) }

  private func isToday(_ day: Date) -> Bool { Calendar.current.isDate(day, inSameDayAs: today) }

  private func covers(_ period: DateInterval) -> Bool {
    reading.value.map { $0.window.start <= period.start && period.end <= $0.window.end } ?? false
  }

  private func focus(in period: DateInterval) -> Date {
    let within = { (day: Date) in period.start <= day && day < period.end }

    return within(selected) ? selected : within(today) ? today : period.start
  }

  private func pick(_ day: Date) {
    selected = day

    let target = scope.offset(from: today, to: day)

    if target != page { withAnimation(.snappy) { page = target } }
  }

  private func step(_ by: Int) {
    let next = min(max((page ?? 0) + by, Self.pages.lowerBound), Self.pages.upperBound)

    withAnimation(.snappy) { page = next }
  }

  private func showToday() {
    selected = today
    withAnimation(.snappy) { page = 0 }
  }

  private func load() async {
    let window = scope.window(around: shown.start)

    await reading.load(app.client) { client in
      let sources = try await client.calendar(from: window.start, to: window.end)

      return CalendarRead(
        window: window, agenda: Occurrence.all(sources),
        problems: [sources.homeError, sources.googleError].compactMap { $0 })
    }
  }
}

private struct CalendarBar: View {
  @Binding var scope: CalendarScope
  let title: String
  let showsToday: Bool
  let step: (Int) -> Void
  let today: () -> Void

  var body: some View {
    VStack(spacing: 8) {
      Picker("Show", selection: $scope) {
        ForEach(CalendarScope.allCases, id: \.self) { scope in
          Text(scope.rawValue.capitalized).tag(scope)
        }
      }
      .pickerStyle(.segmented)

      HStack(spacing: 4) {
        Button("Previous", systemImage: "chevron.left") { step(-1) }
        Text(title).font(.headline).foregroundStyle(Palette.text).lineLimit(1).minimumScaleFactor(0.8)
          .frame(maxWidth: .infinity, alignment: .leading)
          .accessibilityAddTraits(.isHeader)
          .accessibilityIdentifier("calendar-period")
        Button("Next", systemImage: "chevron.right") { step(1) }
        Button("Today") { today() }.disabled(showsToday).padding(.leading, 8)
      }
      .labelStyle(.iconOnly)
      .buttonStyle(.borderless)
    }
  }
}

struct EventRow: View {
  let event: Occurrence

  var body: some View {
    HStack(spacing: 12) {
      RoundedRectangle(cornerRadius: 2).fill(EventRow.tint(event)).frame(width: 4, height: 38)

      VStack(alignment: .leading, spacing: 2) {
        Text(event.title).foregroundStyle(Palette.text).lineLimit(2)
        Text([event.calendarName, event.location].compactMap { $0 }.joined(separator: " · "))
          .font(.caption).foregroundStyle(Palette.dim).lineLimit(1)
      }

      Spacer(minLength: 8)

      Text(event.startTime).font(.mono(12)).foregroundStyle(Palette.muted).multilineTextAlignment(.trailing)
    }
  }

  static func tint(_ event: Occurrence) -> Color {
    switch event.source {
    case .visor: Palette.accent
    case .home: Palette.blue
    case .google: Palette.purple
    }
  }
}
