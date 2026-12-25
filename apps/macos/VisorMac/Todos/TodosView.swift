import SwiftUI
import VisorKit

struct TodosView: View {
  @Environment(AppModel.self) private var app
  @ShownDashboard private var dashboard
  @AppStorage("todosByProject") private var byProject = false
  @State private var filter = TodoFilter()
  private var settings: Cached<SettingsSnapshot> { app.queries[SettingsService.snapshot] }
  @State private var opened: OwnerTodo?
  @State private var cursor: String?
  @State private var showsDone = false
  @State private var narrow = false
  @State private var inlineTools = false

  var body: some View {
    let todos = dashboard?.todos ?? []
    let work = TodoProgress.work(todos, app.queries)
    let jira = TodoFilter.jiraProjects(settings.value?.settings ?? [:])
    let kept = todos.filter { filter.keeps($0, work: work, jiraProjects: jira) }
    let lookup = TodoLookup(dashboard)
    let rows = TodoRowsContext(
      order: todos.map(\.id), work: work, opened: opened?.id, lookup: lookup, narrow: narrow
    ) { opened = $0 }

    list(todos: todos, kept: kept, rows: rows, jira: jira)
      .entryDetails(item: $opened, detents: { _ in [] }) { todo in TodoDrawer(todo: todo) { opened = nil } }
      .onGeometryChange(for: Bool.self) { [room = Self.toolbarRoom] in
        $0.size.width > 0 && $0.size.width < room
      } action: {
        inlineTools = $0
      }
      .pageTitle("Todos", subtitle: dashboard == nil ? nil : "\(todos.filter { !$0.done }.count) open")
      .pageTools {
        if !inlineTools {
          PageGap()
          PageTool { grouping }
          PageTool { filterMenu(work: work, jira: jira).button }
          PageTool { DeskSearchField(prompt: Self.searchPrompt, text: $filter.text) }
        }
      }
      .task { await TodoProgress.watch(app) }
      .task { await settings.watch() }
  }

  private func list(
    todos: [OwnerTodo], kept: [OwnerTodo], rows: TodoRowsContext, jira: [String: [String]]
  )
    -> some View
  {
    let groups = TodoGroups(kept)
    let filtered = filter.narrows || !filter.text.isEmpty
    let open = todos.filter { !$0.done }.count
    let shown = kept.filter { !$0.done }.count
    let pageWidth = PageColumn.width
    let smallCutoff = PageColumn.narrow
    let smallSide = Space.md
    let wideSide = Space.pageMargin
    let narrowRoom = Self.narrowRoom

    return List(
      selection: Binding {
        cursor
      } set: { next in
        cursor = next

        if let id = next, let todo = todos.first(where: { $0.id == id }) {
          ListRowClick.handleSelection { opened = todo }
        }
      }
    ) {
      if inlineTools {
        HStack(spacing: Space.xs) {
          DeskSearchField(prompt: Self.searchPrompt, text: $filter.text, width: nil)
          filterMenu(work: rows.work, jira: jira).button
          grouping
        }
        .environment(\.toolbarItemSpaced, true)
        .vimControls(.pageTools)
        .todoPageRow(bottom: Space.sm)
      }

      TodoCapture(withLinks: true).frame(height: TodoCapture.height).todoPageRow()

      if dashboard == nil {
        TodoRowsGhost(narrow: narrow)
      } else if todos.isEmpty {
        NoTodos()
      } else {
        if shown > 0 || !filtered {
          if byProject {
            ForEach(Self.projects(groups, jira: jira, lookup: rows.lookup), id: \.path) { group in
              SectionHeading(title: group.name, count: group.todos.count) {
                projectMark(group.path, lookup: rows.lookup)
              }
              .todoHeadingRow()

              rowsOf(group.todos, rows: rows)
            }
          } else {
            when(groups, filtered: filtered, rows: rows)
          }
        }

        if filtered { hiddenByFilters(open: open, shown: shown) }

        if !groups.completed.isEmpty { completed(groups.completed, rows: rows) }
      }
    }
    .environment(\.defaultMinListRowHeight, 0)
    .listPage()
    .ringRefreshable {
      await app.refresh()
      app.queries.invalidate(TodosService.root)
    }
    .onGeometryChange(for: Bool.self) { proxy in
      let width = proxy.size.width
      let side = width > 0 && width < smallCutoff ? smallSide : wideSide
      let margin = max(side, (width - pageWidth) / 2)

      return width > 0 && width - 2 * margin < narrowRoom
    } action: { _, next in
      narrow = next
    }
    .onKeyPress(.return) {
      guard opened == nil, let todo = todos.first(where: { $0.id == cursor }) else { return .ignored }

      opened = todo

      return .handled
    }
  }

  private var grouping: some View {
    DeskSegments(label: "Group by", selection: $byProject, choices: [(false, "When"), (true, "Project")])
  }

  private func filterMenu(work: [String: TodoWork], jira: [String: [String]]) -> TodoFilterMenu {
    TodoFilterMenu(
      filter: $filter, open: (dashboard?.todos ?? []).filter { !$0.done }, work: work, jiraProjects: jira)
  }

  private static let searchPrompt = "Search todos"
  fileprivate static let toolbarRoom: CGFloat = 900
  fileprivate static let narrowRoom: CGFloat = 620

  fileprivate static let headingTop = Space.lg

  @ViewBuilder
  private func when(_ groups: TodoGroups, filtered: Bool, rows: TodoRowsContext) -> some View {
    if !groups.today.isEmpty || !filtered {
      SectionHeading(title: "Today", count: groups.today.count).todoHeadingRow()

      if groups.today.isEmpty {
        NothingToday()
      } else {
        rowsOf(groups.today, rows: rows)
      }
    }

    if !groups.upcoming.isEmpty {
      SectionHeading(title: "Upcoming", count: groups.upcoming.reduce(0) { $0 + $1.todos.count })
        .todoHeadingRow()

      ForEach(groups.upcoming, id: \.day) { day in
        TodoDayRow(day: day.day, first: day.day == groups.upcoming.first?.day)

        rowsOf(day.todos, rows: rows, opens: false, closes: day.day == groups.upcoming.last?.day)
      }
    }

    if !groups.someday.isEmpty {
      SectionHeading(title: "Someday", count: groups.someday.count).todoHeadingRow()
      rowsOf(groups.someday, rows: rows)
    }
  }

  fileprivate static func dayLabel(_ day: Date) -> String {
    let calendar = Calendar.current

    if calendar.isDateInTomorrow(day) { return "Tomorrow" }

    let format = Date.FormatStyle.dateTime.weekday(.abbreviated).month(.abbreviated).day()

    return day.formatted(calendar.isDate(day, equalTo: .now, toGranularity: .year) ? format : format.year())
  }

  @ViewBuilder
  private func hiddenByFilters(open: Int, shown: Int) -> some View {
    let hidden = open - shown

    if shown == 0 || hidden > 0 {
      HStack(spacing: Space.sm) {
        Text(
          shown == 0
            ? "No open todos match these filters."
            : "\(hidden) open \(hidden == 1 ? "todo" : "todos") hidden by filters.")
        Button("Clear") { filter = TodoFilter() }.buttonStyle(BoardButtonStyle())
      }
      .font(.system(size: 14))
      .foregroundStyle(Palette.muted)
      .frame(maxWidth: .infinity, alignment: shown == 0 ? .center : .leading)
      .padding(.horizontal, Space.sm)
      .padding(.vertical, shown == 0 ? Space.xl : 0)
      .todoPageRow(top: Self.headingTop)
    }
  }

  @ViewBuilder
  private func completed(_ todos: [OwnerTodo], rows: TodoRowsContext) -> some View {
    Button {
      DeskMotion.panel { showsDone.toggle() }
    } label: {
      SectionHeading(title: "Completed", count: todos.count) { FoldChevron(open: showsDone) }.contentShape(.rect)
    }
    .buttonStyle(.plain)
    .accessibilityValue(showsDone ? "Open" : "Folded")
    .todoHeadingRow()

    if showsDone { rowsOf(todos, rows: rows, sortable: false) }
  }

  private func rowsOf(
    _ todos: [OwnerTodo], rows: TodoRowsContext, sortable: Bool = true, opens: Bool = true, closes: Bool = true
  ) -> some View {
    ForEach(todos) { todo in
      TodoListRow(todo: todo, rows: rows, sortable: sortable, chosen: cursor == todo.id)
        .onTapGesture {
          ListRowClick.handleTap {
            cursor = todo.id
            opened = todo
          }
        }
        .todoRow(
          first: opens && todo.id == todos.first?.id, last: closes && todo.id == todos.last?.id,
          hairline: todo.id != todos.first?.id, chosen: cursor == todo.id || opened?.id == todo.id,
          focused: cursor == todo.id ? nil : false
        )
        .tag(todo.id)
    }
    .onMove(perform: sortable ? { from, to in move(todos, from: from, to: to, order: rows.order) } : nil)
  }

  private func move(_ todos: [OwnerTodo], from: IndexSet, to: Int, order: [String]) {
    guard from.count == 1, let index = from.first else { return }

    let moving = todos[index]
    let target = to > index ? todos[to - 1] : todos[to]

    guard let landing = TodoDrop(order, moving: moving.id, onto: target.id) else { return }

    Haptics.alignment()
    Task { await app.attempt("Couldn't move the todo", TodosService.move(moving, before: landing.before)) }
  }

  @ViewBuilder
  private func projectMark(_ path: String, lookup: TodoLookup) -> some View {
    if let project = lookup.projectsByPath[path] {
      ProjectIcon(project: project, size: 16)
    } else {
      Image(systemName: "folder").font(.system(size: 13)).foregroundStyle(Palette.dim)
    }
  }

  fileprivate static func projects(
    _ groups: TodoGroups, jira: [String: [String]], lookup: TodoLookup
  ) -> [(
    path: String, name: String, todos: [OwnerTodo]
  )] {
    let open = groups.today + groups.upcoming.flatMap(\.todos) + groups.someday
    let byPath = Dictionary(grouping: open) { TodoFilter.project(of: $0, jiraProjects: jira) ?? "" }

    return byPath.map { path, todos in
      (path: path, name: path.isEmpty ? "General" : name(path, lookup: lookup), todos: todos)
    }
    .sorted {
      ($0.path.isEmpty ? 1 : 0, $0.name.lowercased()) < ($1.path.isEmpty ? 1 : 0, $1.name.lowercased())
    }
  }

  private static func name(_ path: String, lookup: TodoLookup) -> String {
    lookup.projectsByPath[path]?.name ?? ProjectGroups.repositoryName(path)
  }
}

struct TodosGhost: View {
  @State private var width: CGFloat = 0

  var body: some View {
    let narrow = width > 0 && width - 2 * PageColumn.margin(in: width) < TodosView.narrowRoom

    List {
      if width > 0, width < TodosView.toolbarRoom {
        Color.clear.frame(height: ControlHeight.regular).todoPageRow(bottom: Space.sm)
      }

      TodoCaptureGhost().frame(height: TodoCapture.height).todoPageRow()
      TodoRowsGhost(narrow: narrow)
    }
    .environment(\.defaultMinListRowHeight, 0)
    .listPage()
    .onGeometryChange(for: CGFloat.self) {
      $0.size.width
    } action: {
      width = $0
    }
  }
}

private struct TodoRowsGhost: View {
  private struct Part {
    let title: String
    let days: [(day: Date?, todos: [OwnerTodo])]

    var count: Int { days.reduce(0) { $0 + $1.todos.count } }
  }

  @Environment(AppModel.self) private var app
  @AppStorage("todosByProject") private var byProject = false
  let narrow: Bool

  var body: some View {
    let todos = app.dashboard.map { $0.todos ?? [] } ?? GhostSamples.todos

    if todos.isEmpty {
      NoTodos()
    } else {
      let groups = TodoGroups(todos)
      let lookup = TodoLookup(app.dashboard)
      let context = TodoRowsContext(order: [], work: [:], opened: nil, lookup: lookup, narrow: narrow) { _ in }

      ForEach(Array(parts(groups, lookup: lookup).enumerated()), id: \.offset) { place, part in
        SectionHeading(title: part.title, count: part.count)
          .ghost(place * 3, label: place == 0 ? "Loading todos" : nil)
          .todoHeadingRow()

        if part.count == 0 { NothingToday() }

        ForEach(Array(part.days.enumerated()), id: \.offset) { day, entry in
          if let date = entry.day { TodoDayRow(day: date, first: day == 0) }

          ForEach(Array(entry.todos.enumerated()), id: \.offset) { index, todo in
            TodoListRow(todo: todo, rows: context, sortable: false)
              .ghost(place * 3 + index + 1)
              .todoRow(
                first: entry.day == nil && index == 0,
                last: day == part.days.count - 1 && index == entry.todos.count - 1, hairline: index > 0
              )
              .selectionDisabled()
          }
        }
      }

      if !groups.completed.isEmpty {
        SectionHeading(title: "Completed", count: groups.completed.count) { FoldChevron(open: false) }.ghost()
          .todoHeadingRow()
      }
    }
  }

  private func parts(_ groups: TodoGroups, lookup: TodoLookup) -> [Part] {
    if byProject {
      let settings = app.queries[SettingsService.snapshot].value?.settings ?? [:]

      return TodosView.projects(groups, jira: TodoFilter.jiraProjects(settings), lookup: lookup).map {
        Part(title: $0.name, days: [(nil, $0.todos)])
      }
    }

    let later = [
      Part(title: "Upcoming", days: groups.upcoming.map { ($0.day, $0.todos) }),
      Part(title: "Someday", days: [(nil, groups.someday)]),
    ]

    return [Part(title: "Today", days: [(nil, groups.today)])] + later.filter { $0.count > 0 }
  }
}

private struct TodoDayRow: View {
  let day: Date
  let first: Bool

  var body: some View {
    Text(TodosView.dayLabel(day)).font(.system(size: 14, weight: .medium)).foregroundStyle(Palette.dim)
      .padding(.leading, TodoListRow.lead)
      .padding(.trailing, Space.sm)
      .padding(.top, Space.sm)
      .padding(.bottom, Space.xxs)
      .accessibilityAddTraits(.isHeader)
      .frame(maxWidth: .infinity, alignment: .leading)
      .pageListRowInset()
      .listRowInsets(CardSlice.flush)
      .listRowSeparator(.hidden)
      .listRowBackground(CardSlice(first: first, last: false))
      .selectionDisabled()
  }
}

private struct NoTodos: View {
  var body: some View {
    Text("Nothing to do yet. Add a todo above.").font(.system(size: 16)).foregroundStyle(Palette.dim)
      .frame(maxWidth: .infinity)
      .padding(.vertical, Space.xl)
      .todoPageRow(top: TodosView.headingTop)
  }
}

private struct NothingToday: View {
  var body: some View {
    Text("Nothing due today.").font(.system(size: 16)).foregroundStyle(Palette.dim)
      .padding(.vertical, Space.xs)
      .padding(.horizontal, Space.sm)
      .frame(maxWidth: .infinity, alignment: .leading)
      .todoPageRow(top: Space.xxs)
  }
}

extension View {
  fileprivate func todoPageRow(top: CGFloat = 0, bottom: CGFloat = 0) -> some View {
    padding(.top, top)
      .padding(.bottom, bottom)
      .pageListRowInset()
      .listRowInsets(CardSlice.flush)
      .listRowBackground(Color.clear)
      .listRowSeparator(.hidden)
      .selectionDisabled()
  }

  fileprivate func todoHeadingRow() -> some View { todoPageRow(top: TodosView.headingTop, bottom: Space.sm) }

  fileprivate func todoRow(
    first: Bool, last: Bool, hairline: Bool = true, chosen: Bool = false, focused: Bool? = nil
  ) -> some View {
    pageCardRow(chosen: chosen, focused: focused, hairline: hairline && !first, first: first, last: last)
  }
}

extension TodoFilterMenu {
  var button: some View { FilterButton(active: filter.narrows, groups: groups) }

  private var groups: [FilterGroup] {
    let projects = TodoFilter.projects(open, jiraProjects: jiraProjects, name: name)
    var groups = [
      FilterGroup(
        title: "State",
        rows: states.map { state in toggle(state.rawValue, state.label, count(state), picked(state)) }),
      FilterGroup(
        title: "Projects",
        rows: projects.map { toggle($0.path, $0.name, $0.count, picked($0.path)) }),
      FilterGroup(title: nil, rows: [toggle("general", "General", open.filter(TodoFilter.isGeneral).count, general)]),
    ]

    if filter.narrows {
      groups.append(
        FilterGroup(
          title: nil,
          rows: [FilterRow(id: "clear", title: "Clear filters", symbol: "xmark", selected: false, pick: clear)]
        ))
    }

    return groups.filter { !$0.rows.isEmpty }
  }

  private func toggle(_ id: String, _ title: String, _ count: Int, _ on: Binding<Bool>) -> FilterRow {
    FilterRow(id: id, title: title, count: count, selected: on.wrappedValue) { on.wrappedValue.toggle() }
  }
}
