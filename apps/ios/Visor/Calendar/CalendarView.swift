import SwiftUI
import VisorKit

struct CalendarView: View {
  @Environment(AppModel.self) private var app
  @AppStorage(CalendarSettings.scope) private var savedScope = CalendarSettings.defaultScope
  // oxlint-disable-next-line visor/comments
  // A change to an AppStorage value lands outside withAnimation's transaction, so the zoom runs on a copy.
  @State private var scope: CalendarScope
  @State private var window: DateInterval
  @AppStorage(CalendarSettings.hidden) private var hiddenKeys = ""
  @State private var reading = Resource<CalendarRead>()
  @State private var planned = Resource<[PlannedItem]>()
  @State private var days = CalendarDays()
  @State private var origin = 0
  @State private var page: Int? = 0
  @State private var selected = Calendar.current.startOfDay(for: .now)
  @State private var showing: Occurrence?
  @State private var editingTodo: OwnerTodo?
  @State private var openedCron: String?
  @State private var cronSwitches = CronSwitches()
  @State private var deleting: Occurrence?
  @State private var creating = false
  @GestureState(resetTransaction: Transaction(animation: Self.zooming)) private var pinch: CGFloat = 1
  @State private var anchor = UnitPoint.center
  @State private var inward = true
  @State private var size = CGSize(width: 400, height: 800)

  private static let zooming = Animation.spring(response: 0.42, dampingFraction: 0.86)

  init() {
    let scope =
      UserDefaults.standard.string(forKey: CalendarSettings.scope).flatMap(CalendarScope.init)
      ?? CalendarSettings.defaultScope

    _scope = State(initialValue: scope)
    _window = State(initialValue: scope.window(around: .now))
  }

  var body: some View {
    VStack(spacing: 0) {
      header

      ZStack {
        VStack(spacing: 0) {
          pager
            .frame(height: scope == .month ? MonthGrid.height(shown) : nil)
            .animation(.snappy, value: MonthGrid.height(shown))

          if scope == .month {
            agenda
              .contentMargins(.top, Self.fade, for: .scrollContent)
              .mask {
                VStack(spacing: 0) {
                  LinearGradient(colors: [.clear, .black], startPoint: .top, endPoint: .bottom).frame(height: Self.fade)
                  Color.black.ignoresSafeArea(edges: .bottom)
                }
              }
          }
        }
        .id(scope)
        .transition(zoomTransition)
      }
      .scaleEffect(stretch, anchor: anchor)
      .onGeometryChange(for: CGSize.self, of: \.size) { size = $0 }
      .simultaneousGesture(
        MagnifyGesture()
          .updating($pinch) { value, pinch, _ in pinch = value.magnification }
          .onChanged { value in if pinch == 1 { anchor = value.startAnchor } }
          .onEnded { zoom($0.magnification) }
      )
    }
    .screenBackground()
    .pageTitle("Calendar")
    .toolbar {
      ToolbarItem(placement: .topBarTrailing) {
        CalendarFilterMenu(
          calendars: reading.value?.calendars.calendars ?? [], schedules: schedules, hiddenKeys: $hiddenKeys)
      }
      ToolbarItem(placement: .topBarTrailing) {
        Button("New event", systemImage: "plus") { creating = true }
      }
    }
    .task(id: window) { await load() }
    .task(id: window) { await loadPlanned() }
    .onChange(of: app.dashboard) { Task { await loadPlanned() } }
    .onChange(of: hiddenKeys) { days = CalendarDays(events) }
    .onChange(of: page) {
      selected = focus(in: shown)
      follow()
    }
    .onChange(of: scope) {
      savedScope = scope
      follow()
    }
    .sheet(item: $showing) {
      EventSheet(event: $0, reminder: reading.value?.reminder) { Task { await load() } }
        .failureAlert()
    }
    .sheet(item: $editingTodo) { TodoEditor(todo: $0).failureAlert() }
    .navigationDestination(item: $openedCron) { CronDetail(id: $0, switches: cronSwitches) }
    .sheet(isPresented: $creating) {
      EventEditor(
        event: nil, day: selected, reminder: reading.value?.reminder,
        calendars: reading.value?.calendars ?? CalendarList()
      ) { Task { await load() } }
      .failureAlert()
    }
  }

  private static let fade: CGFloat = 16

  private var pager: some View {
    ScrollView(.horizontal) {
      LazyHStack(spacing: 0) {
        ForEach(origin - 1000...origin + 1000, id: \.self) { offset in
          let period = period(offset)

          CalendarPage(
            scope: scope, period: period, events: days, focus: focus(in: period), open: open, pick: pick
          )
          .equatable()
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
    let day = days.on(selected)

    return CardList {
      if !problems.isEmpty {
        SwipeCard(inset: 16) {
          ForEach(problems, id: \.self) { problem in
            Label(problem, systemImage: "exclamationmark.triangle")
              .font(.subheadline)
              .foregroundStyle(Palette.yellow)
              .cardRowSurface()
          }
        }
      }

      Text(DayHeading.of(selected))
        .font(.subheadline.weight(.semibold))
        .foregroundStyle(isToday(selected) ? Palette.accent : Palette.muted)
        .cardHeader()

      SwipeCard(inset: 32) {
        if loading, let event = GhostSamples.events.first {
          EventRow(event: event).ghostRow(0, label: "Loading the calendar").cardRowSurface()
        } else if day.isEmpty {
          Text("Nothing on")
            .font(.subheadline)
            .foregroundStyle(Palette.dim)
            .cardRowSurface()
        } else {
          ForEach(day) { event in
            Button {
              open(event)
            } label: {
              EventRow(event: event)
            }
            .buttonStyle(CardRowStyle())
            .iconSwipeActions(edge: .trailing, allowsFullSwipe: false) {
              if case .visor = event.source {
                Button("Delete", systemImage: "trash") { deleting = event }.swipe(.destroy)
              }
            }
            .eventDeletion(event, isPresented: $deleting.presents(event)) { Task { await load() } }
          }
        }
      }
    }
    .ringRefreshable {
      await load()
      await loadPlanned()
    }
  }

  private var header: some View {
    let heading = scope.heading(shown)

    return HStack(alignment: .firstTextBaseline, spacing: 8) {
      HStack(alignment: .firstTextBaseline, spacing: 8) {
        Text(heading.title).font(.title2.weight(.bold)).foregroundStyle(Palette.text)

        if let subtitle = heading.subtitle {
          Text(subtitle).font(.title3).foregroundStyle(Palette.dim)
        }
      }
      .lineLimit(1)
      .minimumScaleFactor(0.8)
      .contentTransition(.numericText())
      .accessibilityElement(children: .combine)
      .accessibilityAddTraits(.isHeader)
      .accessibilityIdentifier("calendar-period")

      Spacer(minLength: 8)

      if !shown.holds(.now) {
        Button(action: showToday) {
          Text("Today").font(.subheadline.weight(.semibold)).foregroundStyle(Palette.accent)
            .padding(.horizontal, 14)
            .padding(.vertical, 7)
            .glassEffect(Palette.glass.interactive(), in: .capsule)
        }
        .buttonStyle(.plain)
        .accessibilityIdentifier("calendar-today")
        .transition(.opacity.combined(with: .scale(0.9)))
      }
    }
    .animation(.snappy, value: heading)
    .padding(.horizontal, 20)
    .padding(.top, 10)
    .padding(.bottom, 6)
  }

  private var events: [Occurrence] {
    guard let read = reading.value else { return [] }

    let hidden = CalendarFilterMenu.hidden(hiddenKeys)

    return Occurrence.all(read.sources, calendars: read.calendars.calendars, planned: planned.value ?? [])
      .filter { event in !event.filterKeys.contains { hidden.contains($0) } }
  }

  private var schedules: [Cron] {
    let hidden = CalendarFilterMenu.hidden(hiddenKeys)
    let shown = Set((planned.value ?? []).compactMap { $0.kind?.cron })

    return (app.dashboard?.crons ?? []).filter { shown.contains($0.id) || hidden.contains(PlannedItem.cronKey($0.id)) }
  }

  private var loading: Bool { reading.value == nil && reading.problem == nil }

  private var problems: [String] {
    reading.problem.map { [$0] } ?? (reading.value?.problems ?? []) + (planned.problem.map { [$0] } ?? [])
  }

  private var today: Date { Calendar.current.startOfDay(for: .now) }

  private var shown: DateInterval { period(page ?? 0) }

  private func period(_ offset: Int) -> DateInterval { scope.period(offset, from: today) }

  private func isToday(_ day: Date) -> Bool { Calendar.current.isDate(day, inSameDayAs: today) }

  private func focus(in period: DateInterval) -> Date {
    period.holds(selected) ? selected : period.holds(today) ? today : period.start
  }

  // oxlint-disable-next-line visor/comments
  // The page follows the fingers, with little give when there's no level further that way.
  private var stretch: CGFloat {
    let next = pinch > 1 ? scope.zoomedIn : scope.zoomedOut

    return pow(pinch, next == nil ? 0.06 : 0.3)
  }

  private var zoomTransition: AnyTransition {
    let small = AnyTransition.scale(scale: 0.6, anchor: anchor).combined(with: .opacity)
    let large = AnyTransition.scale(scale: 1.5, anchor: anchor).combined(with: .opacity)

    return inward ? .asymmetric(insertion: small, removal: large) : .asymmetric(insertion: large, removal: small)
  }

  private func pick(_ day: Date, zoomTo next: CalendarScope?) {
    selected = day

    if let next {
      anchor = spot(of: day)
      go(to: next)
    } else if !shown.holds(day) {
      withAnimation(.snappy) { page = scope.offset(from: today, to: day) }
    }
  }

  private func zoom(_ magnification: CGFloat) {
    let next = magnification < 0.8 ? scope.zoomedOut : magnification > 1.25 ? scope.zoomedIn : nil

    if let next { go(to: next) }
  }

  private func go(to next: CalendarScope) {
    inward = next == scope.zoomedIn
    let target = next.offset(from: today, to: selected)

    withAnimation(Self.zooming) {
      scope = next
      origin = target
      page = target
    }
  }

  // oxlint-disable-next-line visor/comments
  // Roughly where a tapped month or day sits on screen, so the next level grows out of it.
  private func spot(of day: Date) -> UnitPoint {
    let calendar = Calendar.current

    switch scope {
    case .year:
      let index = calendar.component(.month, from: day) - 1

      return UnitPoint(x: (CGFloat(index % 3) + 0.5) / 3, y: (CGFloat(index / 3) + 0.5) / 4 * 0.8)
    case .month:
      let index = CalendarScope.grid(shown).firstIndex { calendar.isDate($0, inSameDayAs: day) } ?? 0

      return UnitPoint(x: (CGFloat(index % 7) + 0.5) / 7, y: (22 + (CGFloat(index / 7) + 0.5) * 48) / size.height)
    case .week, .day:
      let index = CalendarScope.days(in: shown).firstIndex { calendar.isDate($0, inSameDayAs: day) } ?? 0

      return UnitPoint(x: (CGFloat(index) + 0.5) / 7, y: 0.05)
    }
  }

  private func showToday() {
    selected = today
    origin = 0
    withAnimation(.snappy) { page = 0 }
  }

  private func follow() {
    if window.start > shown.start || shown.end > window.end { window = scope.window(around: shown.start) }
  }

  private func open(_ event: Occurrence) {
    guard case .planned(let kind, _) = event.source else {
      showing = event
      return
    }

    switch kind {
    case .todo(let id): editingTodo = app.dashboard?.todos?.first { $0.id == id }
    case .snoozed(let chat): app.path.append(.conversation(chat))
    case .run(let cron): openedCron = cron
    }
  }

  private func load() async {
    let window = window

    await reading.load(app.client) { client in
      async let calendars = client.calendars()
      let sources = try await client.calendar(from: window.start, to: window.end)
      let list = (try? await calendars) ?? CalendarList()

      guard window == self.window else { throw CancellationError() }

      return CalendarRead(
        sources: sources, problems: [sources.homeError, sources.googleError].compactMap { $0 }, calendars: list,
        reminder: sources.reminder)
    }
    days = CalendarDays(events)
  }

  private func loadPlanned() async {
    let window = window

    await planned.load(app.client) { client in
      let items = try await client.planned(from: window.start, to: window.end)

      guard window == self.window else { throw CancellationError() }

      return items
    }
    days = CalendarDays(events)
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
    Palette.calendar(event.tint)
  }
}
