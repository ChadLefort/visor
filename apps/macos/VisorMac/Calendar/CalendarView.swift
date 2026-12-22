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
  @ShownDashboard private var dashboard
  @Environment(\.windowVisibility) private var window
  @AppStorage("calendarMode") private var mode = CalendarMode.month
  @AppStorage("calendarDayPanel") private var dayPanel = true
  @AppStorage(CalendarSettings.hidden) private var hiddenKeys = ""
  @State private var feed = CalendarFeed(window: CalendarScope.month.window(around: .now))
  @State private var day = Calendar.current.startOfDay(for: .now)
  @State private var opened = CalendarOpened()
  @State private var jumping = false
  @State private var width: CGFloat = 0

  var body: some View {
    let period = mode.period(day)

    VStack(alignment: .leading, spacing: Space.sm) {
      ForEach(feed.problems, id: \.self) { problem in
        Label(problem, systemImage: "exclamationmark.triangle").foregroundStyle(Palette.yellow)
      }

      if inline { controls }

      HStack(alignment: .top, spacing: Space.sm) {
        board(period).frame(maxWidth: .infinity, maxHeight: .infinity)

        if showsDayPanel {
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
    .task(id: feed.window) { await feed.follow(app.queries, in: window) }
    .task(id: feed.window) { await feed.followPlanned(app.queries) }
    .onChange(of: PlannedFrom(dashboard)) { app.queries.invalidate(CalendarService.root.appending("planned")) }
    .onChange(of: hiddenKeys) { feed.hide(hiddenKeys) }
    .onChange(of: period) { follow(period) }
    .calendarOpening($opened, feed: feed)
    .environment(feed)
    .toggleStyle(.switch)
    .pageTitle("Calendar", subtitle: title(period))
    .pageTools {
      if !inline {
        PageGap(flexible: true)
        steps
        legend
        modes
        viewing
      }
    }
  }

  // oxlint-disable-next-line visor/comments -- NSToolbar folds the items it has no room for into its overflow menu
  /// The toolbar has no room for the calendar's own controls beside the window's in a narrow window or pane, so they
  /// take a row over the board there, as the web's second header row does.
  private var inline: Bool { width > 0 && width < Self.toolbarRoom }

  private var dayPanelFits: Bool {
    mode != .agenda && width - CalendarDayList.width(in: width) >= Self.boardLeast
  }

  private var showsDayPanel: Bool { dayPanel && dayPanelFits }

  private var controls: some View {
    ViewThatFits(in: .horizontal) {
      controlRow { modes.bar(.trailing) }

      controlRow {
        BoardPicker(
          title: "Calendar view", selection: $mode, choices: CalendarMode.allCases.map { ($0, $0.title) }
        )
        .vimControls(.pageTools)
      }
    }
    .environment(\.toolbarItemSpaced, true)
  }

  private func controlRow(@ViewBuilder modes: () -> some View) -> some View {
    HStack(spacing: Space.xs) {
      steps.bar(.trailing)
      modes()
      Spacer(minLength: 0)
      viewing.bar(.trailing)
    }
  }

  private var dayList: some View {
    CalendarDayList(
      day: day, events: feed.days.on(day), calendars: feed.reading.value?.calendars.calendars ?? [],
      loading: feed.loading, open: open, create: create
    )
    .ringRefreshable { await feed.load(app.queries) }
  }

  @ViewBuilder private func board(_ period: DateInterval) -> some View {
    switch mode {
    case .month:
      MonthBoard(
        month: period, events: feed.days, calendars: feed.reading.value?.calendars.calendars ?? [],
        loading: feed.loading, listsDay: showsDayPanel, day: $day, open: open, create: create
      )
      .stepsDays(move)
    case .week:
      WeekBoard(week: period, events: feed.days, loading: feed.loading, day: $day, open: open).stepsDays(move)
    case .agenda:
      AgendaList(
        period: period, events: feed.days, calendars: feed.reading.value?.calendars.calendars ?? [],
        loading: feed.loading, open: open, create: create
      )
      .ringRefreshable { await feed.load(app.queries) }
    }
  }

  private var steps: some PageTools {
    PageTool { CalendarSteps(mode: mode, day: $day) }
  }

  @PageToolsBuilder private var legend: some PageTools {
    if width >= Self.legendRoom {
      PageTool { CalendarLegend() }
    }
  }

  private var modes: some PageTools {
    PageTool {
      DeskSegments(label: "Calendar view", selection: $mode, choices: CalendarMode.allCases.map { ($0, $0.title) })
    }
  }

  @PageToolsBuilder private var viewing: some PageTools {
    PageTool {
      Button("Go to a date", systemImage: "calendar") { jumping = true }
        .buttonStyle(ToolbarButtonStyle(iconOnly: true))
        .hint("Go to a date")
        .anchoredPopover(isPresented: $jumping, arrowEdge: .bottom) {
          PopoverPanel { MonthCalendar(selection: $day) { jumping = false } }
        }
    }

    PageTool {
      CalendarFilterMenu(
        calendars: feed.reading.value?.calendars.calendars ?? [], schedules: feed.schedules(dashboard),
        hiddenKeys: $hiddenKeys
      )
      .button
    }

    if dayPanelFits {
      PageTool {
        Button(dayPanel ? "Hide day panel" : "Show day panel", systemImage: "sidebar.right") { dayPanel.toggle() }
          .buttonStyle(ToolbarButtonStyle(iconOnly: true))
          .hint(dayPanel ? "Hide day panel" : "Show day panel")
      }
    }

    PageTool {
      Button("New event", systemImage: "plus") { opened.entry = .new(day) }
        .buttonStyle(ToolbarButtonStyle(prominent: true, iconOnly: true))
        .hint("New event")
    }
  }

  private func title(_ period: DateInterval) -> String {
    switch mode {
    case .month: return period.start.formatted(.dateTime.month(.wide).year())
    case .week, .agenda:
      let last = Calendar.current.date(byAdding: .day, value: -1, to: period.end) ?? period.start

      let end =
        Calendar.current.isDate(period.start, equalTo: last, toGranularity: .month)
        ? last.formatted(.dateTime.day()) + ", " + last.formatted(.dateTime.year())
        : last.formatted(.dateTime.month(.abbreviated).day().year())

      return "\(period.start.formatted(.dateTime.month(.abbreviated).day())) to \(end)"
    }
  }

  private static let toolbarRoom: CGFloat = 1000
  private static let legendRoom: CGFloat = 1300
  private static let boardLeast: CGFloat = 760

  private func open(_ event: Occurrence) { opened.open(event, in: app) }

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

private struct CalendarSteps: View {
  @Environment(\.toolbarItemSpaced) private var spaced
  let mode: CalendarMode
  @Binding var day: Date

  var body: some View {
    HStack(spacing: 0) {
      Button("Previous", systemImage: "chevron.left") { day = mode.moved(day, by: -1) }
        .labelStyle(.iconOnly)
        .keyboardShortcut(.leftArrow, modifiers: .command)
        .hint("Previous \(mode.rawValue)")

      Button("Today") { day = Calendar.current.startOfDay(for: .now) }.fixedSize()

      Button("Next", systemImage: "chevron.right") { day = mode.moved(day, by: 1) }
        .labelStyle(.iconOnly)
        .keyboardShortcut(.rightArrow, modifiers: .command)
        .hint("Next \(mode.rawValue)")
    }
    .buttonStyle(CalendarStepStyle())
    .controlGlass(in: .capsule)
    .padding(.horizontal, spaced ? 0 : ToolbarButtonStyle.itemGap)
  }
}

private struct CalendarStepStyle: ButtonStyle {
  @State private var hovering = false

  func makeBody(configuration: Configuration) -> some View {
    configuration.label
      .font(.system(size: 13.5, weight: .medium))
      .foregroundStyle(Palette.text)
      .padding(.horizontal, Space.xs)
      .frame(minWidth: 34)
      .frame(height: ToolbarButtonStyle.height)
      .background {
        Capsule().fill(Palette.text.opacity(configuration.isPressed ? 0.1 : hovering ? 0.06 : 0))
          .padding(Space.xxs)
      }
      .vimKeyboardRing(in: Capsule())
      .contentShape(.capsule)
      .onHover { hovering = $0 }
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
