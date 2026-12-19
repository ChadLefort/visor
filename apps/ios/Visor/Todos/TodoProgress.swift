import SwiftUI
import VisorKit

@Observable
final class TodoProgress {
  private let here = Resource<[String: TodoWork]>()
  private let there = Resource<[String: TodoWork]>()

  func work(_ todos: [OwnerTodo]) -> [String: TodoWork] {
    TodoWork.of(todos, here: here.value, there: there.problem == nil ? there.value : [:])
  }

  func load(_ app: AppModel) async {
    async let mine: Void = here.load(app.client) { try await $0.todoProgress() }

    if app.dashboard?.todos?.contains(where: \.mayRunElsewhere) == true {
      await there.load(app.client) { try await $0.linkedTodoProgress() }
    }

    await mine
  }
}

extension OwnerTodo {
  var overdue: Bool { !done && (due.map { $0 < .now } ?? false) }

  var dueDetail: String? {
    guard let due else { return repeats ? "Repeats" : nil }

    let time = due.formatted(date: .omitted, time: .shortened)

    if Calendar.current.isDateInToday(due) { return overdue ? "Overdue · \(time)" : "Today · \(time)" }

    return due.formatted(.dateTime.month(.abbreviated).day().hour().minute())
  }

  var dueDay: String? {
    guard let due else { return nil }

    let calendar = Calendar.current

    if calendar.isDateInToday(due) { return "Today" }
    if calendar.isDateInYesterday(due) { return "Yesterday" }
    if calendar.isDateInTomorrow(due) { return "Tomorrow" }

    let days = calendar.dateComponents([.day], from: calendar.startOfDay(for: .now), to: due).day ?? 0

    return (-6...6).contains(days)
      ? due.formatted(.dateTime.weekday(.abbreviated)) : due.formatted(.dateTime.month(.abbreviated).day())
  }
}
