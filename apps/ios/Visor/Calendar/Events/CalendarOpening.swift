import SwiftUI
import VisorKit

struct CalendarOpened {
  var entry: CalendarEntry?
  var cron: String?

  mutating func open(_ occurrence: Occurrence, in app: AppModel) {
    guard case .planned(let kind, _) = occurrence.source else {
      entry = .event(occurrence)
      return
    }

    switch kind {
    case .todo(let id): entry = app.dashboard?.todos?.first { $0.id == id }.map(CalendarEntry.todo)
    case .snoozed(let chat): app.path.append(.conversation(chat))
    case .run(let id): cron = id
    }
  }
}

enum CalendarEntry: Identifiable {
  case event(Occurrence)
  case todo(OwnerTodo)
  case new(Date)

  var id: String {
    switch self {
    case .event(let event): event.id
    case .todo(let todo): "todo:\(todo.id)"
    case .new(let day): "new:\(day.timeIntervalSince1970)"
    }
  }

  var detents: Set<PresentationDetent> {
    if case .new = self { [.large] } else { [.medium, .large] }
  }
}

extension View {
  func calendarOpening(_ opened: Binding<CalendarOpened>, feed: CalendarFeed) -> some View {
    modifier(CalendarOpening(opened: opened, feed: feed))
  }
}

private struct CalendarOpening: ViewModifier {
  @Environment(AppModel.self) private var app
  @Binding var opened: CalendarOpened
  let feed: CalendarFeed
  @State private var cronSwitches = CronSwitches()

  func body(content: Content) -> some View {
    content
      .entryDetails(item: $opened.entry, detents: \.detents) { details($0).failureAlert() }
      .navigationDestination(item: $opened.cron) { CronDetail(id: $0, switches: cronSwitches) }
  }

  @ViewBuilder private func details(_ entry: CalendarEntry) -> some View {
    switch entry {
    case .event(let event):
      #if canImport(UIKit)
        EventSheet(event: event, reminder: feed.reading.value?.reminder, changed: reload) { opened.entry = nil }
      #else
        EventDrawer(event: event, reminder: feed.reading.value?.reminder, changed: reload) { opened.entry = nil }
      #endif
    case .todo(let todo):
      #if canImport(UIKit)
        TodoEditor(todo: todo) { opened.entry = nil }
      #else
        TodoDrawer(todo: todo) { opened.entry = nil }
      #endif
    case .new(let day):
      #if canImport(UIKit)
        EventEditor(
          event: nil, day: day, reminder: feed.reading.value?.reminder,
          calendars: feed.reading.value?.calendars ?? CalendarList()
        ) {
          reload()
        } close: {
          opened.entry = nil
        }
      #else
        MacEventEditor(
          event: nil, day: day, reminder: feed.reading.value?.reminder,
          calendars: feed.reading.value?.calendars ?? CalendarList()
        ) {
          reload()
        } close: {
          opened.entry = nil
        }
      #endif
    }
  }

  private func reload() { Task { await feed.load(app.queries) } }
}
