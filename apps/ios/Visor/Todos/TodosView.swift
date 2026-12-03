import SwiftUI
import VisorKit

struct TodosView: View {
  @Environment(AppModel.self) private var app
  @State private var editing: OwnerTodo?
  @State private var deleting: String?
  @State private var completed = 0
  @State private var filter = TodoFilter()
  @State private var progress = Resource<[String: TodoWork]>()
  @State private var linkedProgress = Resource<[String: TodoWork]>()
  @State private var settings = Resource<SettingsSnapshot>()

  var body: some View {
    let work = TodoWork.of(
      todos, here: progress.value, there: linkedProgress.problem == nil ? linkedProgress.value : [:])
    let jira = TodoFilter.jiraProjects(settings.value?.settings ?? [:])
    let groups = TodoGroups(todos.filter { filter.keeps($0, work: work, jiraProjects: jira) })

    List {
      if app.dashboard == nil {
        Section("Today") {
          ForEach(Array(GhostSamples.todos.enumerated()), id: \.offset) { index, todo in
            TodoRow(todo: todo, toggle: {}, open: {}).ghostRow(index, label: "Loading todos")
          }
        }
        .listRowBackground(Palette.panel)
      }

      section("Today", groups.today)

      ForEach(groups.upcoming, id: \.day) { day in
        section(day.day.formatted(.dateTime.weekday(.wide).month().day()), day.todos)
      }

      section("Someday", groups.someday)
      section("Done", groups.completed)
    }
    .listScreen()
    .pageTitle("Todos")
    .searchable(text: $filter.text, prompt: "Search todos")
    .refreshable {
      await app.refresh()
      await loadProgress()
    }
    .task(id: app.dashboard?.todos) { await loadProgress() }
    .task { await settings.load(app.client) { try await $0.settings() } }
    .sensoryFeedback(.success, trigger: completed)
    .overlay {
      if app.dashboard?.todos?.isEmpty ?? false {
        ContentUnavailableView(
          "No todos", systemImage: "checkmark.circle", description: Text("Tap + to add one, or ask Visor to."))
      } else if !todos.isEmpty, groups.today.isEmpty, groups.upcoming.isEmpty, groups.someday.isEmpty,
        groups.completed.isEmpty
      {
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
    .sheet(item: $editing) { TodoEditor(todo: $0).failureAlert() }
  }

  private var todos: [OwnerTodo] { app.dashboard?.todos ?? [] }

  private func loadProgress() async {
    async let here: Void = progress.load(app.client) { try await $0.todoProgress() }

    if todos.contains(where: \.mayRunElsewhere) {
      await linkedProgress.load(app.client) { try await $0.linkedTodoProgress() }
    }

    await here
  }

  @ViewBuilder
  private func section(_ title: String, _ todos: [OwnerTodo]) -> some View {
    if !todos.isEmpty {
      Section(title) {
        ForEach(todos) { todo in
          TodoRow(todo: todo) {
            completed += 1
            TodoRow.toggle(todo, in: app)
          } open: {
            editing = todo
          }
          .swipeActions(edge: .leading) {
            Button(todo.done ? "Reopen" : "Done", systemImage: todo.done ? "arrow.uturn.backward" : "checkmark") {
              TodoRow.toggle(todo, in: app)
            }
            .tint(Palette.green)
          }
          .swipeActions(edge: .trailing, allowsFullSwipe: false) {
            Button("Delete", systemImage: "trash", role: .destructive) { deleting = todo.id }
          }
          .todoDeletion(
            todo,
            isPresented: Binding(
              get: { deleting == todo.id },
              set: { shown in
                if !shown, deleting == todo.id { deleting = nil }
              }))
        }
      }
      .listRowBackground(Palette.panel)
    }
  }
}

struct TodoRow: View {
  let todo: OwnerTodo
  let toggle: () -> Void
  let open: () -> Void

  static func toggle(_ todo: OwnerTodo, in app: AppModel) {
    app.perform(todo.done ? "Couldn't reopen the todo" : "Couldn't complete the todo") { try await $0.toggle(todo) }
  }

  var body: some View {
    HStack(alignment: .top, spacing: 12) {
      Button(action: toggle) {
        Image(systemName: todo.done ? "checkmark.circle.fill" : "circle")
          .font(.title3)
          .foregroundStyle(todo.done ? Palette.accent : Palette.dim)
          .contentTransition(.symbolEffect(.replace))
      }
      .buttonStyle(.plain)
      .accessibilityLabel(todo.done ? "Reopen" : "Done")

      Button(action: open) {
        VStack(alignment: .leading, spacing: 3) {
          Text(todo.title)
            .foregroundStyle(todo.done ? Palette.dim : Palette.text)
            .strikethrough(todo.done, color: Palette.dim)
            .frame(maxWidth: .infinity, alignment: .leading)

          if !todo.notes.isEmpty {
            Text(todo.notes).font(.subheadline).foregroundStyle(Palette.muted).lineLimit(2)
          }

          if let detail {
            Label(detail, systemImage: todo.repeats ? "repeat" : "clock")
              .font(.caption)
              .foregroundStyle(overdue ? Palette.red : Palette.dim)
          }
        }
        .contentShape(.rect)
      }
      .buttonStyle(.plain)
    }
    .padding(.vertical, 2)
  }

  private var overdue: Bool { !todo.done && (todo.due.map { $0 < .now } ?? false) }

  private var detail: String? {
    guard let due = todo.due else { return todo.repeats ? "Repeats" : nil }

    let calendar = Calendar.current
    let time = due.formatted(date: .omitted, time: .shortened)

    if calendar.isDateInToday(due) { return overdue ? "Overdue · \(time)" : "Today · \(time)" }

    return due.formatted(.dateTime.month(.abbreviated).day().hour().minute())
  }
}
