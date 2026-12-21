import SwiftUI
import VisorKit

@Observable
final class EventDraft {
  let event: VisorEvent?
  var title: String
  var location: String
  var notes: String
  var times: EventTimes
  var reminder: EventReminder?
  var target: String
  var linking = false
  private var links: VisorEvent.Links
  private(set) var saving = false

  init(event: VisorEvent?, day: Date, calendar: String?) {
    self.event = event
    title = event?.title ?? ""
    location = event?.location ?? ""
    notes = event?.body ?? ""
    times = event.flatMap { EventTimes($0.time) } ?? EventTimes(on: day)
    reminder = event?.reminder.flatMap(EventReminder.init)
    target = calendar ?? "pi"
    links = event?.links ?? VisorEvent.Links()
  }

  var heading: String { event == nil ? "New event" : "Edit event" }
  var startLabel: String { times.allDay ? "First day" : "Starts" }
  var endLabel: String { times.allDay ? "Last day" : "Ends" }

  var savable: Bool {
    !title.trimmingCharacters(in: .whitespaces).isEmpty && times.problem == nil && !saving
  }

  func reminderChoices(fallback: String?) -> [(value: EventReminder?, name: String)] {
    let standard = EventReminder.defaultLabel(allDay: times.allDay, fallback: fallback).lowercased()

    return [(nil, "Default (\(standard))")] + EventReminder.allCases.map { (Optional($0), $0.label) }
  }

  /// Only a new event picks its calendar. The list can arrive after the sheet opens, so it is read as it stands.
  func calendars(_ app: AppModel) -> [CalendarInfo] {
    event == nil ? app.queries[CalendarService.calendars].value?.writable ?? [] : []
  }

  /// Links stay with Visor's own events, as Google's have nowhere to keep them.
  func linkable(_ app: AppModel) -> Bool { google(app) == nil }

  func linked(_ app: AppModel) -> [LinkChoice] { links.choices(todos: todos(app), chats: chats(app)) }

  func offer(_ app: AppModel) -> LinkOffer { VisorEvent.Links.offer(todos: todos(app), chats: chats(app)) }

  func rules(_ app: AppModel) -> LinkRules { links.rules(linked(app)) }

  func link(_ choice: LinkChoice, set: Bool, in app: AppModel) { links.change(choice, set: set, todos: todos(app)) }

  func save(_ app: AppModel) async -> Bool {
    guard savable else { return false }

    let google = google(app)
    let body = VisorEvent.edit(
      event, title: title, notes: notes, location: location, allDay: times.allDay, start: times.start, end: times.end,
      links: links, reminder: reminder)

    saving = true

    defer { saving = false }

    let saved: Void? = await app.attempt("Couldn't save the event") { [event] in
      if let google { try await $0.addGoogleEvent(calendar: google, body) } else { try await $0.save(event, body) }
    }

    return saved != nil
  }

  func delete(_ app: AppModel) async -> Bool {
    guard let event, !saving else { return false }

    saving = true

    defer { saving = false }

    return await app.delete(event)
  }

  private func google(_ app: AppModel) -> String? { calendars(app).first { $0.key == target }?.googleID }

  private func todos(_ app: AppModel) -> [OwnerTodo] { app.dashboard?.todos ?? [] }

  private func chats(_ app: AppModel) -> [LinkChat] { (app.dashboard?.conversations ?? []).map(LinkChat.init) }
}

extension AppModel {
  func delete(_ event: VisorEvent) async -> Bool {
    await attempt("Couldn't delete the event") { try await $0.delete(event) } != nil
  }
}

struct EventLinkPicker: View {
  @Environment(AppModel.self) private var app
  let draft: EventDraft

  var body: some View {
    LinkPicker(offer: draft.offer(app), client: app.client, rules: draft.rules(app)) { choice, set in
      draft.link(choice, set: set, in: app)

      return true
    }
  }
}
