import SwiftUI
import VisorKit

struct TodosView: View {
  @Environment(AppModel.self) private var app
  @State private var editing: OwnerTodo?
  @State private var deleting: OwnerTodo?
  @State private var completed = 0
  @State private var filter = TodoFilter()
  @State private var progress = TodoProgress()
  @State private var settings = Resource<SettingsSnapshot>()

  var body: some View {
    let work = progress.work(todos)
    let jira = TodoFilter.jiraProjects(settings.value?.settings ?? [:])
    let groups = TodoGroups(todos.filter { filter.keeps($0, work: work, jiraProjects: jira) })

    CardList {
      if app.dashboard == nil {
        Text("Today").cardTitle()

        SwipeCard {
          ForEach(Array(GhostSamples.todos.enumerated()), id: \.offset) { index, todo in
            TodoRow(todo: todo, toggle: {}, open: {}).ghostRow(index, label: "Loading todos").cardRowSurface()
          }
        }
      }

      section("Today", groups.today)

      ForEach(groups.upcoming, id: \.day) { day in
        section(day.day.formatted(.dateTime.weekday(.wide).month().day()), day.todos)
      }

      section("Someday", groups.someday)
      section("Done", groups.completed)
    }
    .pageTitle("Todos")
    .searchable(text: $filter.text, prompt: "Search todos")
    .ringRefreshable {
      await app.refresh()
      await progress.load(app)
    }
    .task(id: app.dashboard?.todos) { await progress.load(app) }
    .task { await settings.load(app.client) { try await $0.settings() } }
    .sensoryFeedback(.success, trigger: completed)
    .overlay {
      if app.dashboard?.todos?.isEmpty ?? false {
        MascotEmptyState(
          title: "No todos", message: "Add one, or ask Visor to.",
          primary: .init(label: "Add a todo", symbol: "plus") { app.addingTodo = true })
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
    .sheet(item: $editing) { TodoEditor(todo: $0) { editing = nil }.drawer().failureAlert() }
  }

  private var todos: [OwnerTodo] { app.dashboard?.todos ?? [] }

  @ViewBuilder
  private func section(_ title: String, _ todos: [OwnerTodo]) -> some View {
    if !todos.isEmpty {
      Text(title).cardTitle()

      SwipeCard {
        ForEach(todos) { todo in
          TodoRow(todo: todo) {
            completed += 1
            app.toggle(todo)
          } open: {
            editing = todo
          }
          .cardRowSurface()
          .iconSwipeActions(edge: .leading) {
            Button(todo.done ? "Reopen" : "Done", systemImage: todo.done ? "arrow.uturn.backward" : "checkmark") {
              app.toggle(todo)
            }
            .swipe(todo.done ? .undo : .done)
          }
          .iconSwipeActions(edge: .trailing, allowsFullSwipe: false) {
            Button("Delete", systemImage: "trash") { deleting = todo }.swipe(.destroy)
          }
          .todoDeletion(todo, isPresented: $deleting.presents(todo))
        }
      }
    }
  }
}

struct TodoRow: View {
  let todo: OwnerTodo
  let toggle: () -> Void
  let open: () -> Void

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

  private var overdue: Bool { todo.overdue }

  private var detail: String? { todo.dueDetail }
}
