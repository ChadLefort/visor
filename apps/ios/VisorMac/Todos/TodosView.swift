import SwiftUI
import VisorKit

struct TodosView: View {
  @Environment(AppModel.self) private var app
  @AppStorage("todosByProject") private var byProject = false
  @State private var filter = TodoFilter()
  @State private var progress = TodoProgress()
  @State private var settings = Resource<SettingsSnapshot>()
  @State private var opened: OwnerTodo?
  @State private var cursor: String?
  @State private var showsDone = false

  var body: some View {
    let todos = app.dashboard?.todos ?? []
    let work = progress.work(todos)
    let jira = TodoFilter.jiraProjects(settings.value?.settings ?? [:])
    let kept = todos.filter { filter.keeps($0, work: work, jiraProjects: jira) }
    let rows = TodoRowsContext(order: todos.map(\.id), work: work, opened: opened?.id) { opened = $0 }

    list(todos: todos, kept: kept, rows: rows, jira: jira)
      .entryDetails(item: $opened, detents: { _ in [] }) { todo in TodoDrawer(todo: todo) { opened = nil } }
      .pageTitle("Todos", subtitle: app.dashboard == nil ? nil : "\(todos.filter { !$0.done }.count) open")
      .toolbar { tools(work: work, jira: jira) }
      .task(id: app.dashboard?.todos) { await progress.load(app) }
      #if DEBUG
        // oxlint-disable-next-line visor/comments -- -todoOpen is passed by the screenshot capture scripts
        /// For screenshots: `-todoOpen YES` opens the first open todo's drawer once the todos load.
        .onChange(of: todos.isEmpty, initial: true) {
          if UserDefaults.standard.bool(forKey: "todoOpen") { opened = todos.first { !$0.done } }
        }
      #endif
      .task { await settings.load(app.client) { try await $0.settings() } }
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

    return List(selection: $cursor) {
      TodoCapture(withLinks: true).frame(height: TodoCapture.height).todoPageRow()

      if app.dashboard == nil {
        TodoGroupHeading(title: "Today", count: GhostSamples.todos.count).todoHeadingRow()

        ForEach(Array(GhostSamples.todos.enumerated()), id: \.offset) { index, todo in
          TodoListRow(todo: todo, rows: TodoRowsContext(order: [], work: [:], opened: nil) { _ in })
            .ghostRow(index, label: "Loading todos")
            .todoRow()
            .selectionDisabled()
        }
      } else if todos.isEmpty {
        Text("Nothing to do yet. Add a todo above.").font(.system(size: 16)).foregroundStyle(Palette.dim)
          .frame(maxWidth: .infinity)
          .padding(.vertical, Space.xl)
          .todoPageRow(top: Self.headingTop)
      } else {
        if shown > 0 || !filtered {
          if byProject {
            ForEach(projects(groups, jira: jira), id: \.path) { group in
              TodoGroupHeading(title: group.name, count: group.todos.count) { projectMark(group.path) }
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
    .desktopPageWidth()
    .onKeyPress(.return) {
      guard opened == nil, let todo = todos.first(where: { $0.id == cursor }) else { return .ignored }

      opened = todo

      return .handled
    }
  }

  @ToolbarContentBuilder private func tools(work: [String: TodoWork], jira: [String: [String]]) -> some ToolbarContent {
    ToolbarSpacer(.flexible)

    ToolbarItem(placement: .primaryAction) {
      DeskSegments(label: "Group by", selection: $byProject, choices: [(false, "When"), (true, "Project")])
    }
    .sharedBackgroundVisibility(.hidden)

    ToolbarSpacer(.fixed)

    ToolbarItem(placement: .primaryAction) {
      TodoFilterMenu(
        filter: $filter, open: (app.dashboard?.todos ?? []).filter { !$0.done }, work: work, jiraProjects: jira
      )
      .button
    }
    .sharedBackgroundVisibility(.hidden)

    ToolbarItem(placement: .primaryAction) { DeskSearchField(prompt: "Search todos", text: $filter.text) }
      .sharedBackgroundVisibility(.hidden)
  }

  fileprivate static let headingTop = Space.lg

  @ViewBuilder
  private func when(_ groups: TodoGroups, filtered: Bool, rows: TodoRowsContext) -> some View {
    if !groups.today.isEmpty || !filtered {
      TodoGroupHeading(title: "Today", count: groups.today.count).todoHeadingRow()

      if groups.today.isEmpty {
        Text("Nothing due today.").font(.system(size: 16)).foregroundStyle(Palette.dim)
          .padding(.vertical, Space.xs)
          .padding(.horizontal, Space.sm)
          .frame(maxWidth: .infinity, alignment: .leading)
          .todoPageRow(top: Space.xxs)
      } else {
        rowsOf(groups.today, rows: rows)
      }
    }

    if !groups.upcoming.isEmpty {
      TodoGroupHeading(title: "Upcoming", count: groups.upcoming.reduce(0) { $0 + $1.todos.count })
        .todoHeadingRow()

      ForEach(groups.upcoming, id: \.day) { day in
        Text(Self.dayLabel(day.day)).font(.system(size: 14, weight: .medium)).foregroundStyle(Palette.dim)
          .padding(.horizontal, Space.xxs)
          .accessibilityAddTraits(.isHeader)
          .todoPageRow(top: Space.sm, bottom: Space.xxs)

        rowsOf(day.todos, rows: rows)
      }
    }

    if !groups.someday.isEmpty {
      TodoGroupHeading(title: "Someday", count: groups.someday.count).todoHeadingRow()
      rowsOf(groups.someday, rows: rows)
    }
  }

  private static func dayLabel(_ day: Date) -> String {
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
      HStack(spacing: Space.xs) {
        Image(systemName: "chevron.right").font(.system(size: 11, weight: .semibold))
          .rotationEffect(.degrees(showsDone ? 90 : 0))
        Text("Completed")
        CountBubble(note: todos.count.formatted()).accessibilityHidden(true)
      }
      .font(.system(size: 14, weight: .semibold))
      .foregroundStyle(Palette.muted)
      .padding(.horizontal, Space.sm)
      .contentShape(.rect)
    }
    .buttonStyle(.plain)
    .accessibilityLabel("Completed, \(todos.count) todos")
    .accessibilityValue(showsDone ? "Open" : "Folded")
    .todoPageRow(top: Self.headingTop, bottom: Space.xxs)

    if showsDone { rowsOf(todos, rows: rows, sortable: false) }
  }

  private func rowsOf(_ todos: [OwnerTodo], rows: TodoRowsContext, sortable: Bool = true) -> some View {
    ForEach(todos) { todo in
      TodoListRow(todo: todo, rows: rows, sortable: sortable, chosen: cursor == todo.id)
        .onTapGesture {
          cursor = todo.id
          opened = todo
        }
        .todoRow()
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
    app.perform("Couldn't move the todo") { try await $0.move(moving, before: landing.before) }
  }

  @ViewBuilder
  private func projectMark(_ path: String) -> some View {
    if let project = app.dashboard?.projects?.first(where: { $0.path == path }) {
      ProjectIcon(project: project, size: 16)
    } else {
      Image(systemName: "folder").font(.system(size: 13)).foregroundStyle(Palette.dim)
    }
  }

  private func projects(
    _ groups: TodoGroups, jira: [String: [String]]
  ) -> [(
    path: String, name: String, todos: [OwnerTodo]
  )] {
    let open = groups.today + groups.upcoming.flatMap(\.todos) + groups.someday
    let byPath = Dictionary(grouping: open) { TodoFilter.project(of: $0, jiraProjects: jira) ?? "" }

    return byPath.map { path, todos in (path: path, name: path.isEmpty ? "General" : name(path), todos: todos) }
      .sorted {
        ($0.path.isEmpty ? 1 : 0, $0.name.lowercased()) < ($1.path.isEmpty ? 1 : 0, $1.name.lowercased())
      }
  }

  private func name(_ path: String) -> String {
    app.dashboard?.projects?.first { $0.path == path }?.name ?? ProjectGroups.repositoryName(path)
  }
}

private struct TodoGroupHeading<Icon: View>: View {
  let title: String
  let count: Int
  @ViewBuilder let icon: () -> Icon

  var body: some View {
    HStack(spacing: Space.xs) {
      icon()
      Text(title).lineLimit(1)
      CountBubble(note: count.formatted()).accessibilityHidden(true)
    }
    .font(.system(size: 14, weight: .semibold))
    .foregroundStyle(Palette.muted)
    .padding(.horizontal, Space.xxs)
    .accessibilityElement(children: .combine)
    .accessibilityLabel("\(title), \(count) todos")
    .accessibilityAddTraits(.isHeader)
  }
}

extension TodoGroupHeading where Icon == EmptyView {
  init(title: String, count: Int) { self.init(title: title, count: count) { EmptyView() } }
}

extension View {
  fileprivate func todoPageRow(top: CGFloat = 0, bottom: CGFloat = 0) -> some View {
    padding(.top, top)
      .padding(.bottom, bottom)
      .listRowInsets(CardSlice.flush)
      .listRowBackground(Color.clear)
      .listRowSeparator(.hidden)
      .selectionDisabled()
  }

  fileprivate func todoHeadingRow() -> some View { todoPageRow(top: TodosView.headingTop, bottom: Space.xxs) }

  fileprivate func todoRow() -> some View {
    listRowInsets(
      EdgeInsets(
        top: Space.xxs, leading: CardSlice.flush.leading, bottom: Space.xxs, trailing: CardSlice.flush.trailing)
    )
    .listRowBackground(Color.clear)
    .listRowSeparator(.hidden)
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
