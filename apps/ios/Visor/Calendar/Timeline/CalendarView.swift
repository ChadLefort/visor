import SwiftUI
import VisorKit

struct CalendarView: View {
  @Environment(AppModel.self) private var app
  @AppStorage(CalendarSettings.scope) private var savedScope = CalendarSettings.defaultScope
  // oxlint-disable-next-line visor/comments -- an AppStorage change lands outside withAnimation's transaction
  // A change to an AppStorage value lands outside withAnimation's transaction, so the zoom runs on a copy.
  @State private var scope: CalendarScope
  @AppStorage(CalendarSettings.hidden) private var hiddenKeys = ""
  @State private var feed: CalendarFeed
  @State private var origin = 0
  @State private var page: Int? = 0
  @State private var selected = Calendar.current.startOfDay(for: .now)
  @State private var opened = CalendarOpened()
  @State private var deleting: Occurrence?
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
    _feed = State(initialValue: CalendarFeed(window: scope.window(around: .now)))
  }

  var body: some View {
    VStack(spacing: 0) {
      header

      ZStack {
        VStack(spacing: 0) {
          if !monthScrolls { sizedPager }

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
          calendars: feed.reading.value?.calendars.calendars ?? [], schedules: feed.schedules(app.dashboard),
          hiddenKeys: $hiddenKeys)
      }
      ToolbarItem(placement: .topBarTrailing) {
        Button("New event", systemImage: "plus") { opened.entry = .new(selected) }
      }
    }
    .task(id: feed.window) { await feed.follow(app.queries) }
    .task(id: feed.window) { await feed.followPlanned(app.queries) }
    .onChange(of: PlannedFrom(app.dashboard)) { app.queries.invalidate(CalendarService.root.appending("planned")) }
    .onChange(of: hiddenKeys) { feed.hide(hiddenKeys) }
    .onChange(of: page) {
      selected = focus(in: shown)
      follow()
    }
    .onChange(of: scope) {
      savedScope = scope
      follow()
    }
    .calendarOpening($opened, feed: feed)
  }

  private static let fade: CGFloat = 16
  private static let leastAgenda: CGFloat = 110

  private var monthScrolls: Bool { scope == .month && size.height < MonthGrid.tallest + Self.leastAgenda }

  private var sizedPager: some View {
    pager
      .frame(height: scope == .month ? MonthGrid.height(shown) : nil)
      .animation(.snappy, value: MonthGrid.height(shown))
  }

  private var pager: some View {
    ScrollView(.horizontal) {
      LazyHStack(spacing: 0) {
        ForEach(origin - 1000...origin + 1000, id: \.self) { offset in
          let period = period(offset)

          CalendarPage(
            scope: scope, period: period, events: feed.days, focus: focus(in: period), open: open, pick: pick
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
    let day = feed.days.on(selected)

    return CardList {
      if monthScrolls { sizedPager.padding(.horizontal, -16) }

      if !feed.problems.isEmpty {
        SwipeCard(inset: 16) {
          ForEach(feed.problems, id: \.self) { problem in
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
        if feed.loading, let event = GhostSamples.events.first {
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
            .eventDeletion(event, isPresented: $deleting.presents(event)) { Task { await feed.load(app.queries) } }
          }
        }
      }
    }
    .ringRefreshable {
      await feed.load(app.queries)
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
            .controlGlass(in: .capsule)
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

  private var today: Date { Calendar.current.startOfDay(for: .now) }

  private var shown: DateInterval { period(page ?? 0) }

  private func period(_ offset: Int) -> DateInterval { scope.period(offset, from: today) }

  private func isToday(_ day: Date) -> Bool { Calendar.current.isDate(day, inSameDayAs: today) }

  private func focus(in period: DateInterval) -> Date {
    period.holds(selected) ? selected : period.holds(today) ? today : period.start
  }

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
    if feed.window.start > shown.start || shown.end > feed.window.end {
      feed.window = scope.window(around: shown.start)
    }
  }

  private func open(_ event: Occurrence) { opened.open(event, in: app) }
}
