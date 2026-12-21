import SwiftUI
import VisorKit

struct TodosView: View {
  @Environment(AppModel.self) private var app
  @Environment(\.accessibilityReduceMotion) private var still
  @State private var editing: OwnerTodo?
  @State private var deleting: OwnerTodo?
  @State private var completed = 0
  @State private var moved = 0
  // swiftlint:disable:next unused_declaration - read only through its $ binding, which the analyzer misses
  @State private var dragging: String?
  @State private var showsDone = false
  @State private var filter = TodoFilter()
  private var settings: Cached<SettingsSnapshot> { app.queries[SettingsService.snapshot] }

  var body: some View {
    let work = TodoProgress.work(todos, app.queries)
    let jira = TodoFilter.jiraProjects(settings.value?.settings ?? [:])
    let kept = todos.filter { filter.keeps($0, work: work, jiraProjects: jira) }
    let groups = TodoGroups(kept)
    let lists = TodoLists(order: todos.map(\.id), work: work)

    CardList {
      if app.dashboard == nil {
        heading("Today", count: GhostSamples.todos.count).ghost()

        SwipeCard {
          ForEach(Array(GhostSamples.todos.enumerated()), id: \.offset) { index, todo in
            TodoRow(todo: todo).ghostRow(index, label: "Loading todos").cardRowSurface()
          }
        }
      } else if !todos.isEmpty {
        if !groups.today.isEmpty || !(filter.narrows || !filter.text.isEmpty) { today(groups.today, lists: lists) }

        upcoming(groups.upcoming, lists: lists)
        someday(groups.someday, lists: lists)
        done(groups.completed, lists: lists)
      }
    }
    .animation(still ? nil : .snappy, value: kept.map(\.id))
    .pageTitle("Todos")
    .searchable(text: $filter.text, prompt: "Search todos")
    .ringRefreshable {
      await app.refresh()
      app.queries.invalidate(TodosService.root)
    }
    .task { await TodoProgress.watch(app) }
    .task { await settings.watch() }
    .sensoryFeedback(.success, trigger: completed)
    .sensoryFeedback(.impact(flexibility: .soft), trigger: moved)
    .overlay {
      if app.dashboard?.todos?.isEmpty ?? false {
        MascotEmptyState(
          title: "No todos", message: "Add one, or ask Visor to.",
          primary: .init(label: "Add a todo", symbol: "plus") { app.addingTodo = true })
      } else if !todos.isEmpty, kept.isEmpty {
        ContentUnavailableView.search(text: filter.text)
      }
    }
    .toolbar {
      ToolbarItem(placement: .topBarTrailing) {
        TodoFilterMenu(filter: $filter, open: todos.filter { !$0.done }, work: work, jiraProjects: jira)
      }
      ToolbarItem(placement: .topBarTrailing) {
        Button("Add a todo", systemImage: "plus") { app.addingTodo = true }.tint(Palette.text)
      }
    }
    .sheet(item: $editing) { TodoEditor(todo: $0) { editing = nil }.drawer().failureAlert() }
  }

  private var todos: [OwnerTodo] { app.dashboard?.todos ?? [] }

  @ViewBuilder
  private func today(_ todos: [OwnerTodo], lists: TodoLists) -> some View {
    heading("Today", count: todos.count)

    if todos.isEmpty {
      Text("Nothing due today.").font(.subheadline).foregroundStyle(Palette.dim).padding(.horizontal, 16)
        .padding(.top, 14)
    } else {
      SwipeCard { rows(todos, lists: lists) }
    }
  }

  @ViewBuilder
  private func upcoming(_ days: [(day: Date, todos: [OwnerTodo])], lists: TodoLists) -> some View {
    if !days.isEmpty {
      heading("Upcoming", count: days.reduce(0) { $0 + $1.todos.count })

      SwipeCard {
        ForEach(days, id: \.day) { day in
          Text(TodoGroups.dayLabel(day.day))
            .font(.footnote.weight(.semibold))
            .foregroundStyle(Palette.dim)
            .frame(maxWidth: .infinity, alignment: .leading)
            .padding(.horizontal, 16)
            .padding(.top, 12)
            .padding(.bottom, 6)
            .accessibilityAddTraits(.isHeader)

          rows(day.todos, lists: lists)
        }
      }
    }
  }

  @ViewBuilder
  private func someday(_ todos: [OwnerTodo], lists: TodoLists) -> some View {
    if !todos.isEmpty {
      heading("Someday", count: todos.count)
      SwipeCard { rows(todos, lists: lists) }
    }
  }

  @ViewBuilder
  private func done(_ todos: [OwnerTodo], lists: TodoLists) -> some View {
    if !todos.isEmpty {
      Button {
        withAnimation(still ? nil : .snappy) { showsDone.toggle() }
      } label: {
        CountHeading(title: "Completed", count: todos.count, counting: Self.counting(todos.count)) {
          Image(systemName: "chevron.right").font(.caption.weight(.bold)).rotationEffect(.degrees(showsDone ? 90 : 0))
        }
        .contentShape(.rect)
      }
      .buttonStyle(.plain)
      .accessibilityValue(showsDone ? "Open" : "Folded")
      .cardHeader()

      if showsDone { SwipeCard { rows(todos, lists: lists, sortable: false) } }
    }
  }

  private func heading(_ title: String, count: Int) -> some View {
    CountHeading(title: title, count: count, counting: Self.counting(count)).cardHeader()
  }

  private static func counting(_ count: Int) -> String { count == 1 ? "todo" : "todos" }

  // oxlint-disable-next-line visor/comments -- what a list is to the reorder
  /// The rows of one list, which they reorder within, as an upcoming day's do.
  private func rows(_ todos: [OwnerTodo], lists: TodoLists, sortable: Bool = true) -> some View {
    ForEach(todos) { todo in row(todo, lists: lists, list: sortable ? todos.map(\.id) : nil) }
  }

  private func row(_ todo: OwnerTodo, lists: TodoLists, list: [String]?) -> some View {
    let work = lists.work[todo.id]
    let starts = !todo.done && TodoRun(work) == .idle

    return Button {
      editing = todo
    } label: {
      TodoRow(todo: todo, work: work)
    }
    .buttonStyle(CardRowStyle())
    .todoControls(todo) { toggle(todo) }
    .iconSwipeActions(edge: .leading) {
      Button(todo.done ? "Reopen" : "Done", systemImage: todo.done ? "arrow.uturn.backward" : "checkmark") {
        toggle(todo)
      }
      .swipe(todo.done ? .undo : .done)
    }
    .iconSwipeActions(edge: .trailing, allowsFullSwipe: false) {
      Button("Delete", systemImage: "trash") { deleting = todo }.swipe(.destroy)
      if starts { Button("Start chat", systemImage: "play") { start(todo) }.swipe(.run) }
    }
    .contextMenu { menu(todo, work: work, starts: starts) }
    .todoReorderable(todo, in: list, lists: lists, dragging: $dragging) { id, before in
      guard let held = todos.first(where: { $0.id == id }) else { return }

      moved += 1
      Task { await app.attempt("Couldn't move the todo", TodosService.move(held, before: before)) }
    }
    .todoDeletion(todo, isPresented: $deleting.presents(todo))
  }

  @ViewBuilder
  private func menu(_ todo: OwnerTodo, work: TodoWork?, starts: Bool) -> some View {
    if starts { Button("Start chat", systemImage: "play") { start(todo) } }

    if let key = work?.key, work?.on == nil {
      Button("Open its chat", systemImage: "bubble.left") { app.path.append(.conversation(key)) }
    }

    Button("Open details", systemImage: "info.circle") { editing = todo }
    Button(todo.done ? "Reopen" : "Complete", systemImage: todo.done ? "arrow.uturn.backward" : "checkmark") {
      toggle(todo)
    }

    let linked = todo.linkedChats(app.dashboard?.conversations ?? [], working: work?.key)

    if !linked.isEmpty {
      Section("Chats") {
        ForEach(linked) { chat in
          Button(chat.summary, systemImage: "bubble.left") { app.path.append(.conversation(chat.key)) }
        }
      }
    }

    Section {
      Button("Delete todo", systemImage: "trash", role: .destructive) { deleting = todo }.tint(Palette.red)
    }
  }

  private func toggle(_ todo: OwnerTodo) {
    completed += 1
    app.toggle(todo)
  }

  private func start(_ todo: OwnerTodo) {
    Task {
      guard let started = await app.attempt("Couldn't start the todo", { try await $0.start(todo) }) ?? nil else {
        return
      }

      await app.openStarted(started)
    }
  }
}

private struct TodoLists {
  let order: [String]
  let work: [String: TodoWork]
}

extension View {
  // oxlint-disable-next-line visor/comments -- how TodoDrop lands
  /// A held todo lands after this one when it comes from above, and before it from below, as `TodoDrop` places it.
  @ViewBuilder
  fileprivate func todoReorderable(
    _ todo: OwnerTodo, in list: [String]?, lists: TodoLists, dragging: Binding<String?>,
    move: @escaping (_ held: String, _ before: String?) -> Void
  ) -> some View {
    if let list {
      reorderable(todo.id, name: todo.title, dragging: dragging) { held, _ in
        guard list.contains(held), let drop = TodoDrop(lists.order, moving: held, onto: todo.id),
          let from = lists.order.firstIndex(of: held), let to = lists.order.firstIndex(of: todo.id)
        else { return nil }

        return ReorderLanding(edge: to > from ? .bottom : .top) { move(held, drop.before) }
      }
    } else {
      self
    }
  }

  // oxlint-disable-next-line visor/comments -- VoiceOver merges a Button label's children into one element
  /// The row's circle and its done-ask act on their own: buttons over the places the row's label draws them, since
  /// buttons inside the label would join the row's one element.
  fileprivate func todoControls(_ todo: OwnerTodo, toggle: @escaping () -> Void) -> some View {
    overlayPreferenceValue(TodoControlBounds.self) { bounds in
      GeometryReader { proxy in
        if let circle = bounds[.circle] {
          let rect = proxy[circle]

          TodoHit(label: todo.done ? "Reopen" : "Done", action: toggle)
            .frame(width: max(rect.width, 44), height: max(rect.height, 44))
            .position(x: rect.midX, y: rect.midY)
        }

        if let ask = bounds[.ask] {
          let rect = proxy[ask].insetBy(dx: -6, dy: -6)

          TodoHit(label: "Done? Check it off", action: toggle).frame(width: rect.width, height: rect.height)
            .position(x: rect.midX, y: rect.midY)
        }
      }
    }
  }

  fileprivate func todoControl(_ control: TodoControl) -> some View {
    anchorPreference(key: TodoControlBounds.self, value: .bounds) { [control: $0] }
  }
}

private enum TodoControl {
  case circle
  case ask
}

private struct TodoControlBounds: PreferenceKey {
  static var defaultValue: [TodoControl: Anchor<CGRect>] { [:] }

  static func reduce(value: inout [TodoControl: Anchor<CGRect>], nextValue: () -> [TodoControl: Anchor<CGRect>]) {
    value.merge(nextValue()) { $1 }
  }
}

private struct TodoHit: View {
  let label: String
  let action: () -> Void

  var body: some View {
    Button(action: action) { Color.clear.contentShape(.rect) }
      .buttonStyle(.plain)
      .accessibilityLabel(label)
  }
}

struct TodoRow: View {
  @Environment(AppModel.self) private var app
  let todo: OwnerTodo
  var work: TodoWork?

  var body: some View {
    let linked = todo.linkedChats(app.dashboard?.conversations ?? [], working: work?.key)

    HStack(alignment: .top, spacing: 12) {
      TodoMark(done: todo.done).todoControl(.circle)

      VStack(alignment: .leading, spacing: 5) {
        Text(todo.title)
          .fontWeight(todo.done ? .regular : .medium)
          .foregroundStyle(todo.done ? Palette.dim : Palette.text)
          .strikethrough(todo.done, color: Palette.dim)
          .frame(maxWidth: .infinity, alignment: .leading)

        details(linked)
      }
    }
    .padding(.vertical, 2)
  }

  @ViewBuilder
  private func details(_ linked: [Ticket]) -> some View {
    if let ticket = todo.ticket {
      TodoDetail(text: ticket, tint: Palette.blue, mono: true) {
        BrandMark.jira.image.renderingMode(.template).resizable().scaledToFit().frame(width: 12, height: 12)
      }
    }

    if let path = todo.project {
      let project = app.dashboard?.projects?.first { $0.path == path }

      TodoDetail(text: project?.name ?? ProjectGroups.repositoryName(path)) {
        if let project { ProjectIcon(project: project, size: 14) } else { Image(systemName: "folder") }
      }
    }

    if let repeating = todo.repeatLine { TodoDetail(text: repeating) { Image(systemName: "repeat") } }

    ForEach(linked) { chat in
      TodoDetail(text: chat.summary) { StatusIcon(ticket: chat).scaleEffect(0.75) }
    }

    ForEach(todo.nextRuns(app.dashboard?.crons ?? [])) { cron in
      if let next = cron.nextRun {
        TodoDetail(text: "Next \(OwnerTodo.moment(next, near: false))") { Image(systemName: "clock") }
      }
    }

    if let links = todo.urls?.count, links > 0 {
      TodoDetail(text: links == 1 ? "1 link" : "\(links) links") { Image(systemName: "link") }
    }

    if todo.asksIfDone(linked: linked, working: work?.key) {
      TodoDetail(text: "Done? Check it off", tint: Palette.accent) { Image(systemName: "checkmark") }
        .fontWeight(.medium)
        .fixedSize()
        .todoControl(.ask)
        .accessibilityHidden(true)
    }

    if !todo.done {
      progress

      if let due = todo.dueLine() {
        TodoDetail(text: due, tint: todo.overdue ? Palette.yellow : Palette.muted) { Image(systemName: "calendar") }
      }
    }
  }

  @ViewBuilder private var progress: some View {
    let there = work?.on.flatMap { URL(string: $0)?.host() ?? $0 }

    switch TodoRun(work) {
    case .working(let needsYou):
      let words = needsYou ? "Needs you" : "Working"
      let chat = app.dashboard?.conversations.first { $0.key == work?.key }

      TodoDetail(text: there.map { "\(words) on \($0)" } ?? words, tint: needsYou ? Palette.yellow : Palette.accent) {
        StatusIcon(status: chat?.status ?? (needsYou ? .waiting : .running)).scaleEffect(0.75)
      }
      .fontWeight(.semibold)
    case .unknown:
      TodoDetail(text: "Unknown", tint: Palette.dim) { Image(systemName: "questionmark.circle") }
    case .idle:
      EmptyView()
    }
  }
}

private struct TodoDetail<Mark: View>: View {
  let text: String
  var tint = Palette.muted
  var mono = false
  @ViewBuilder let mark: () -> Mark

  var body: some View {
    HStack(spacing: 6) {
      mark().font(.caption).frame(width: 16, height: 16).accessibilityHidden(true)
      Text(text).font(mono ? .mono(12) : .footnote).lineLimit(1)
    }
    .foregroundStyle(tint)
  }
}

struct TodoMark: View {
  let done: Bool

  var body: some View {
    Image(systemName: done ? "checkmark.circle.fill" : "circle")
      .font(.title3)
      .foregroundStyle(done ? Palette.accent : Palette.dim)
      .contentTransition(.symbolEffect(.replace))
      .accessibilityHidden(true)
  }
}

struct TodoCircle: View {
  let todo: OwnerTodo
  let toggle: () -> Void

  var body: some View {
    Button(action: toggle) { TodoMark(done: todo.done) }
      .buttonStyle(.plain)
      .accessibilityLabel(todo.done ? "Reopen" : "Done")
  }
}
