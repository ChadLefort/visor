import SwiftUI
import VisorKit

enum TodoProgress {
  static func work(_ todos: [OwnerTodo], _ queries: QueryStore) -> [String: TodoWork] {
    let there = queries[TodosService.linkedProgress]

    return TodoWork.of(
      todos, here: queries[TodosService.progress].value, there: there.problem == nil ? there.value : [:])
  }

  static func watch(_ app: AppModel) async {
    async let mine: Void = app.queries[TodosService.progress].watch()

    if app.dashboard?.todos?.contains(where: \.mayRunElsewhere) == true {
      await app.queries[TodosService.linkedProgress].watch()
    }

    await mine
  }
}

extension OwnerTodo {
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
