import SwiftUI
import VisorKit

struct CalendarView: View {
  @Environment(AppModel.self) private var app
  @AppStorage(AppPreferences.calendarScope) private var scope = CalendarScope.month
  @AppStorage(AppPreferences.calendarHidden) private var hiddenNames = ""
  @State private var reading = Resource<CalendarRead>()
  @State private var page: Int? = 0
  @State private var selected = Calendar.current.startOfDay(for: .now)
  @State private var showing: Occurrence?
  @State private var creating = false

  private static let pages = -1000...1000

  var body: some View {
    VStack(spacing: 0) {
      pager
        .frame(height: scope == .month ? MonthGrid.height : nil)
        .id(scope)
        .transition(.opacity.combined(with: .scale(0.94)))

      if scope == .month { agenda }
    }
    .screenBackground()
    .simultaneousGesture(MagnifyGesture().onEnded { zoom($0.magnification) })
    .navigationTitle("Calendar")
    .toolbar {
      ToolbarItem(placement: .principal) { title }
      ToolbarItem(placement: .topBarTrailing) { filter }
      ToolbarItem(placement: .topBarTrailing) {
        Button("New event", systemImage: "plus") { creating = true }
      }
    }
    .paletteButton()
    .task { await load() }
    .onChange(of: page) {
      selected = focus(in: shown)
      readIfNeeded()
    }
    .onChange(of: scope) {
      page = scope.offset(from: today, to: selected)
      readIfNeeded()
    }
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
            scope: scope, period: period, events: events, focus: focus(in: period), loading: loading,
            open: { showing = $0 }, pick: pick
          )
          .containerRelativeFrame([.horizontal, .vertical])
        }
      }
      .scrollTargetLayout()
    }
    .scrollTargetBehavior(.paging)
    .scrollPosition(id: $page)
    .scrollIndicators(.hidden)
  }

  private var agenda: some View {
    let day = events.filter { $0.on(selected) }

    return List {
      ForEach(problems, id: \.self) { problem in
        Label(problem, systemImage: "exclamationmark.triangle").font(.subheadline).foregroundStyle(Palette.yellow)
          .listRowBackground(Palette.panel)
      }

      Section {
        if loading, let event = GhostSamples.events.first {
          EventRow(event: event).ghostRow(0, label: "Loading the calendar")
        } else if day.isEmpty {
          Text("Nothing on").font(.subheadline).foregroundStyle(Palette.dim)
        } else {
          ForEach(day) { event in
            Button {
              showing = event
            } label: {
              EventRow(event: event)
            }
          }
        }
      } header: {
        Text(DayHeading.of(selected)).foregroundStyle(isToday(selected) ? Palette.accent : Palette.muted)
      }
      .listRowBackground(Palette.panel)
    }
    .listScreen()
    .refreshable { await load() }
  }

  private var title: some View {
    let heading = scope.heading(shown)

    return Button(action: showToday) {
      VStack(spacing: 0) {
        Text(heading.title).font(.mono(17, weight: .semibold)).foregroundStyle(Palette.text).lineLimit(1)

        if let subtitle = heading.subtitle {
          Text(subtitle).font(.caption).foregroundStyle(Palette.dim).lineLimit(1)
        }
      }
      .contentTransition(.numericText())
    }
    .buttonStyle(.plain)
    .accessibilityLabel([heading.title, heading.subtitle].compactMap { $0 }.joined(separator: ", "))
    .accessibilityHint("Goes to today")
    .accessibilityIdentifier("calendar-period")
  }

  private var filter: some View {
    Menu {
      Section("Calendars") {
        ForEach(calendars, id: \.self) { name in
          Toggle(name, isOn: shows(name))
        }
      }

      if !hidden.isEmpty {
        Button("Show all", systemImage: "eye") { hiddenNames = "" }
      }
    } label: {
      Label(
        "Filter calendars",
        systemImage: hidden.isEmpty ? "line.3.horizontal.decrease" : "line.3.horizontal.decrease.circle.fill")
    }
    .accessibilityIdentifier("calendar-filter")
  }

  private var hidden: Set<String> { Set(hiddenNames.split(separator: "\n").map(String.init)) }

  private var calendars: [String] {
    Set((reading.value?.agenda ?? []).map(\.calendarName)).union(hidden).sorted()
  }

  private var events: [Occurrence] {
    let hidden = hidden

    return (reading.value?.agenda ?? []).filter { !hidden.contains($0.calendarName) }
  }

  private var loading: Bool { reading.value == nil && reading.problem == nil }

  private var problems: [String] { reading.problem.map { [$0] } ?? reading.value?.problems ?? [] }

  private var today: Date { Calendar.current.startOfDay(for: .now) }

  private var shown: DateInterval { period(page ?? 0) }

  private func period(_ offset: Int) -> DateInterval { scope.period(offset, from: today) }

  private func isToday(_ day: Date) -> Bool { Calendar.current.isDate(day, inSameDayAs: today) }

  private func shows(_ name: String) -> Binding<Bool> {
    Binding(
      get: { !hidden.contains(name) },
      set: { shown in
        var next = hidden

        if shown { next.remove(name) } else { next.insert(name) }

        hiddenNames = next.sorted().joined(separator: "\n")
      })
  }

  private func focus(in period: DateInterval) -> Date {
    let within = { (day: Date) in period.start <= day && day < period.end }

    return within(selected) ? selected : within(today) ? today : period.start
  }

  private func pick(_ day: Date, zoomTo next: CalendarScope?) {
    selected = day

    guard let next else { return }

    withAnimation(.snappy) { scope = next }
  }

  private func zoom(_ magnification: CGFloat) {
    let next = magnification < 0.8 ? scope.zoomedOut : magnification > 1.25 ? scope.zoomedIn : nil

    if let next { withAnimation(.snappy) { scope = next } }
  }

  private func showToday() {
    selected = today
    withAnimation(.snappy) { page = 0 }
  }

  private func readIfNeeded() {
    let covered = reading.value.map { $0.window.start <= shown.start && shown.end <= $0.window.end } ?? false

    if !covered { Task { await load() } }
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
