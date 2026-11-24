import SwiftUI
import VisorKit

/// The owner's todos, grouped as the web groups them: today with what's overdue, upcoming by day,
/// someday, and what was done this week. A tap on the circle completes one; a tap on the row edits it.
struct TodosView: View {
  @Environment(AppModel.self) private var app
  @State private var capture = ""
  @State private var editing: OwnerTodo?
  @State private var completed = 0
  @FocusState private var capturing: Bool

  var body: some View {
    let groups = TodoGroups(app.dashboard?.todos ?? [])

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
    .navigationTitle("Todos")
    .toolbarTitleDisplayMode(.large)
    .paletteButton()
    .scrollDismissesKeyboard(.immediately)
    .refreshable { await app.refresh() }
    .sensoryFeedback(.success, trigger: completed)
    .overlay {
      if app.dashboard?.todos?.isEmpty ?? false {
        ContentUnavailableView(
          "No todos", systemImage: "checkmark.circle", description: Text("Add one below, or ask Visor to."))
      }
    }
    // 21 points in from each side lines the field up with the floating tab bar and the Sentinel button.
    .pinnedBar(.bottom, inset: false) { captureField.padding(.horizontal, 21).padding(.bottom, 6) }
    .sheet(item: $editing) { TodoEditor(todo: $0).failureAlert() }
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
          .swipeActions {
            Button("Delete", systemImage: "trash", role: .destructive) {
              app.perform("Couldn't delete the todo") { try await $0.delete(todo) }
            }
          }
          .swipeActions(edge: .leading) {
            Button(todo.done ? "Reopen" : "Done", systemImage: todo.done ? "arrow.uturn.backward" : "checkmark") {
              TodoRow.toggle(todo, in: app)
            }
            .tint(Palette.green)
          }
        }
      }
      .listRowBackground(Palette.panel)
    }
  }

  private var captureField: some View {
    HStack(spacing: 8) {
      Image(systemName: "plus.circle").foregroundStyle(Palette.green).font(.title3)

      TextField("Add a todo", text: $capture, prompt: Text("Add a todo").foregroundStyle(Palette.dim))
        .focused($capturing)
        .submitLabel(.done)
        .onSubmit(add)

      if !capture.isEmpty {
        SendButton(enabled: true, action: add)
      }
    }
    .padding(.leading, 16)
    .padding(.trailing, 6)
    .frame(minHeight: 48)
    .glassEffect(Palette.glass.interactive(), in: .capsule)
  }

  private func add() {
    let title = capture.trimmingCharacters(in: .whitespacesAndNewlines)

    guard !title.isEmpty else { return }

    app.perform("Couldn't add the todo") { try await $0.addTodo(title) }
    capture = ""
  }
}

/// A todo in the list: the circle that completes it, its title, and when it's due, red once late.
struct TodoRow: View {
  let todo: OwnerTodo
  let toggle: () -> Void
  let open: () -> Void

  /// Completes an open todo or reopens a done one, at the revision the list shows.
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
