import SwiftUI
import VisorKit

enum CalendarMode: String, CaseIterable {
  case month, week, agenda

  var title: String { rawValue.capitalized }

  func period(_ day: Date) -> DateInterval {
    switch self {
    case .month: CalendarScope.month.period(from: day, calendar: .desk)
    case .week: CalendarScope.week.period(from: day, calendar: .desk)
    case .agenda:
      DateInterval(start: day, end: Calendar.current.date(byAdding: .day, value: 7, to: day) ?? day)
    }
  }

  func moved(_ day: Date, by step: Int) -> Date {
    let calendar = Calendar.current
    let moved =
      self == .month
      ? calendar.date(byAdding: .month, value: step, to: day) : calendar.date(byAdding: .day, value: step * 7, to: day)

    return moved ?? day
  }
}

struct CalendarView: View {
  @Environment(AppModel.self) private var app
  @AppStorage("calendarMode") private var mode = CalendarMode.month
  @AppStorage("calendarDayPanel") private var dayPanel = true
  @AppStorage(CalendarSettings.hidden) private var hiddenKeys = ""
  @State private var feed = CalendarFeed(window: CalendarScope.month.window(around: .now))
  @State private var day = Calendar.current.startOfDay(for: .now)
  @State private var opened = CalendarOpened()
  @State private var jumping = false
  @State private var width: CGFloat = 0
  #if DEBUG
    @State private var openedAtLaunch = false
  #endif

  var body: some View {
    let period = mode.period(day)

    VStack(alignment: .leading, spacing: Space.lg) {
      ForEach(feed.problems, id: \.self) { problem in
        Label(problem, systemImage: "exclamationmark.triangle").foregroundStyle(Palette.yellow)
      }

      HStack(alignment: .top, spacing: Space.sm) {
        board(period).frame(maxWidth: .infinity, maxHeight: .infinity)

        if dayPanel && mode != .agenda && width - CalendarDayList.width(in: width) >= Self.boardLeast {
          dayList
            .frame(width: CalendarDayList.width(in: width))
            .focusSection()
            .transition(DeskMotion.slide(from: .trailing))
        }
      }
      .animation(DeskMotion.panel(), value: dayPanel)
      .onGeometryChange(for: CGFloat.self) {
        $0.size.width
      } action: {
        width = $0
      }
    }
    .padding(.horizontal, Space.sm)
    .padding(.top, Space.xs)
    .padding(.bottom, Space.sm)
    .task(id: feed.window) { await feed.load(app.client) }
    .task(id: feed.window) { await feed.loadPlanned(app.client) }
    .onChange(of: app.dashboard) { Task { await feed.loadPlanned(app.client) } }
    .onChange(of: hiddenKeys) { feed.hide(hiddenKeys) }
    .onChange(of: period) { follow(period) }
    .calendarOpening($opened, feed: feed)
    #if DEBUG
      .onChange(of: feed.loading, initial: true) { openAtLaunch() }
    #endif
    .environment(feed)
    .toggleStyle(.switch)
    .pageTitle("Calendar", subtitle: title(period))
    .toolbar { tools(period) }
  }

  private var dayList: some View {
    CalendarDayList(
      day: day, events: feed.days.on(day), calendars: feed.reading.value?.calendars.calendars ?? [],
      loading: feed.loading, open: open, create: create)
  }

  @ViewBuilder private func board(_ period: DateInterval) -> some View {
    switch mode {
    case .month:
      MonthBoard(
        month: period, events: feed.days, calendars: feed.reading.value?.calendars.calendars ?? [],
        loading: feed.loading, day: $day, open: open, create: create
      )
      .stepsDays(move)
    case .week:
      WeekBoard(week: period, events: feed.days, loading: feed.loading, day: $day, open: open).stepsDays(move)
    case .agenda:
      AgendaList(
        period: period, events: feed.days, calendars: feed.reading.value?.calendars.calendars ?? [],
        loading: feed.loading, open: open, create: create)
    }
  }

  @ToolbarContentBuilder private func tools(_ period: DateInterval) -> some ToolbarContent {
    ToolbarSpacer(.flexible)
    stepping
    viewing
  }

  @ToolbarContentBuilder private var stepping: some ToolbarContent {
    ToolbarItem(placement: .primaryAction) {
      Button("Previous", systemImage: "chevron.left") { day = mode.moved(day, by: -1) }
        .buttonStyle(ToolbarButtonStyle(iconOnly: true))
        .keyboardShortcut(.leftArrow, modifiers: .command)
        .help("Previous \(mode.rawValue)")
    }
    .sharedBackgroundVisibility(.hidden)

    ToolbarItem(placement: .primaryAction) {
      Button("Today") { day = Calendar.current.startOfDay(for: .now) }.buttonStyle(ToolbarButtonStyle())
    }
    .sharedBackgroundVisibility(.hidden)

    ToolbarItem(placement: .primaryAction) {
      Button("Next", systemImage: "chevron.right") { day = mode.moved(day, by: 1) }
        .buttonStyle(ToolbarButtonStyle(iconOnly: true))
        .keyboardShortcut(.rightArrow, modifiers: .command)
        .help("Next \(mode.rawValue)")
    }
    .sharedBackgroundVisibility(.hidden)
  }

  @ToolbarContentBuilder private var viewing: some ToolbarContent {
    ToolbarSpacer(.fixed)

    if width >= Self.legendRoom {
      ToolbarItem(placement: .primaryAction) { CalendarLegend() }.sharedBackgroundVisibility(.hidden)
      ToolbarSpacer(.fixed)
    }

    ToolbarItem(placement: .primaryAction) {
      DeskSegments(label: "Calendar view", selection: $mode, choices: CalendarMode.allCases.map { ($0, $0.title) })
    }
    .sharedBackgroundVisibility(.hidden)

    ToolbarSpacer(.fixed)

    ToolbarItem(placement: .primaryAction) {
      Button("Go to a date", systemImage: "calendar") { jumping = true }
        .buttonStyle(ToolbarButtonStyle(iconOnly: true))
        .help("Go to a date")
        .popover(isPresented: $jumping, arrowEdge: .bottom) {
          PopoverPanel {
            PopoverHeading("Go to")
            DatePicker("Go to", selection: $day, displayedComponents: .date)
              .datePickerStyle(.graphical)
              .labelsHidden()
              .frame(maxWidth: .infinity)
              .padding(.bottom, Space.xs)
          }
        }
    }
    .sharedBackgroundVisibility(.hidden)

    ToolbarItem(placement: .primaryAction) {
      CalendarFilterMenu(
        calendars: feed.reading.value?.calendars.calendars ?? [], schedules: feed.schedules(app.dashboard),
        hiddenKeys: $hiddenKeys
      )
      .button
    }
    .sharedBackgroundVisibility(.hidden)

    if mode != .agenda {
      ToolbarItem(placement: .primaryAction) {
        Button(dayPanel ? "Hide day panel" : "Show day panel", systemImage: "sidebar.right") { dayPanel.toggle() }
          .buttonStyle(ToolbarButtonStyle(iconOnly: true))
          .help(dayPanel ? "Hide day panel" : "Show day panel")
      }
      .sharedBackgroundVisibility(.hidden)
    }

    ToolbarItem(placement: .primaryAction) {
      Button("New event", systemImage: "plus") { opened.entry = .new(day) }
        .buttonStyle(ToolbarButtonStyle(prominent: true, iconOnly: true))
        .help("New event")
    }
    .sharedBackgroundVisibility(.hidden)
  }

  private func title(_ period: DateInterval) -> String {
    switch mode {
    case .month: return period.start.formatted(.dateTime.month(.wide).year())
    case .week, .agenda:
      let last = Calendar.current.date(byAdding: .day, value: -1, to: period.end) ?? period.start

      return "\(period.start.formatted(.dateTime.month(.abbreviated).day())) to "
        + last.formatted(.dateTime.month(.abbreviated).day().year())
    }
  }

  private static let legendRoom: CGFloat = 1300
  private static let boardLeast: CGFloat = 760

  private func open(_ event: Occurrence) { opened.open(event, in: app) }

  #if DEBUG
    // oxlint-disable-next-line visor/comments -- -calendarOpen is passed by the screenshot capture scripts
    /// For screenshots: `-calendarOpen new` opens New event, `-calendarOpen event` the day's first timed calendar
    /// event once the day's events load.
    private func openAtLaunch() {
      guard !openedAtLaunch, let what = UserDefaults.standard.string(forKey: "calendarOpen") else { return }

      if what == "new" {
        opened.entry = .new(day)
      } else if let event = feed.days.on(day).first(where: { event in
        if case .planned = event.source { false } else { !event.allDay }
      }) {
        open(event)
      } else {
        return
      }

      openedAtLaunch = true
    }
  #endif

  private func create(_ on: Date) { opened.entry = .new(on) }

  private func move(_ direction: MoveCommandDirection) {
    let step =
      switch direction {
      case .left: -1
      case .right: 1
      case .up: -7
      case .down: 7
      default: 0
      }

    day = Calendar.current.date(byAdding: .day, value: step, to: day) ?? day
  }

  private func follow(_ period: DateInterval) {
    let window = feed.window

    if window.start > period.start || period.end > window.end { feed.window = CalendarScope.month.window(around: day) }
  }
}

extension Calendar {
  static var desk: Calendar {
    var calendar = Calendar.current

    calendar.firstWeekday = 2

    return calendar
  }
}

private struct CalendarLegend: View {
  var body: some View {
    HStack(spacing: Space.sm) {
      Label("Event", systemImage: CalendarIcon.calendar.symbol).labelStyle(TintedIconLabel(tint: Palette.blue))

      ForEach(PlannedItem.kinds) { kind in
        Label(kind.label, systemImage: PlannedItem.symbol(kind.kind))
          .labelStyle(TintedIconLabel(tint: Palette.calendar(kind.tint)))
      }
    }
    .font(.system(size: 13))
    .foregroundStyle(Palette.muted)
    .fixedSize()
    .accessibilityElement(children: .combine)
    .accessibilityLabel("Calendar item types")
  }
}

extension PlannedItem {
  static func symbol(_ kind: String) -> String {
    switch kind {
    case "todo": "checkmark.square"
    case "snoozed": "alarm"
    default: "clock"
    }
  }
}

extension View {
  fileprivate func stepsDays(_ move: @escaping (MoveCommandDirection) -> Void) -> some View {
    focusable().focusEffectDisabled().onMoveCommand(perform: move)
  }
}

extension CalendarFilterMenu {
  var button: some View { FilterButton(active: anyHidden, groups: groups) }

  private var groups: [FilterGroup] {
    var groups = [
      FilterGroup(title: "Kinds", rows: PlannedItem.kinds.map { row($0.id, $0.label) }),
      FilterGroup(title: "Calendars", rows: offered.map { row($0.key, $0.name) }),
    ]

    if !schedules.isEmpty, !hidden.contains("run") {
      groups.append(
        FilterGroup(title: "Schedules", rows: schedules.map { row(PlannedItem.cronKey($0.id), $0.title) }))
    }

    if anyHidden {
      groups.append(
        FilterGroup(
          title: nil,
          rows: [FilterRow(id: "show-all", title: "Show all", symbol: "eye", selected: false) { hiddenKeys = "" }]))
    }

    return groups.filter { !$0.rows.isEmpty }
  }

  private func row(_ key: String, _ title: String) -> FilterRow {
    let shown = shows(key)

    return FilterRow(id: key, title: title, selected: shown.wrappedValue) { shown.wrappedValue.toggle() }
  }
}
