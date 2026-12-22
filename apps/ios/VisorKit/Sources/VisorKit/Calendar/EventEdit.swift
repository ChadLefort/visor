import Foundation

extension VisorEvent {
  static let shortest: TimeInterval = 300

  public static func edit(
    _ event: VisorEvent?, title: String, notes: String, location: String, allDay: Bool, start: Date, end: Date,
    links: Links? = nil, reminder: EventReminder? = nil, zone: TimeZone = .current
  ) -> [String: JSONValue] {
    var body: [String: JSONValue] = [
      "title": .string(title.trimmingCharacters(in: .whitespaces)), "body": .string(notes),
      "time": time(allDay: allDay, start: start, end: end, zone: event?.time.timeZone ?? zone.identifier),
    ]

    if !location.isEmpty { body["location"] = .string(location) }

    if let links = links ?? event?.links {
      var kept: [String: JSONValue] = [:]

      for (key, values) in [
        ("todoIds", links.todoIds), ("conversationKeys", links.conversationKeys), ("urls", links.urls),
      ] {
        if let values { kept[key] = .array(values.map(JSONValue.string)) }
      }

      body["links"] = .object(kept)
    }

    if let reminder { body["reminder"] = .string(reminder.rawValue) }

    if let event { body["revision"] = .number(Double(event.revision)) }

    return body
  }

  public static func relinked(_ stored: JSONValue, field: String, value: String, set: Bool) -> JSONValue? {
    guard var event = stored.object else { return nil }

    for key in ["id", "createdAt", "updatedAt"] { event[key] = nil }

    var links = event["links"]?.object ?? [:]
    let list = links[field]?.array?.compactMap(\.string) ?? []

    links[field] = .array(TodoLinks.with(list, value, set: set).map(JSONValue.string))
    event["links"] = .object(links)

    return .object(event)
  }

  /// An all-day event's days, its end the day after its last as the server counts them, or a timed
  /// one's instants in the zone it belongs to.
  static func time(allDay: Bool, start: Date, end: Date, zone: String) -> JSONValue {
    if allDay {
      let calendar = Calendar.current
      let first = calendar.startOfDay(for: start)
      let last = calendar.date(byAdding: .day, value: 1, to: calendar.startOfDay(for: max(end, start))) ?? first

      return .object([
        "kind": .string("all-day"), "startDate": .string(ISO8601.day(first)),
        "endDate": .string(ISO8601.day(last)),
      ])
    }

    return .object([
      "kind": .string("timed"), "start": .string(ISO8601.string(start)),
      "end": .string(ISO8601.string(max(end, start.addingTimeInterval(shortest)))),
      "timeZone": .string(zone),
    ])
  }
}

struct ReminderChoices: Decodable, Sendable {
  struct Choice: Decodable, Sendable {
    let id: String
    let label: String
    let short: String
  }

  let choices: [Choice]
  let `default`: Choice
}

public struct EventReminder: Sendable, Hashable {
  public let rawValue: String
  public let label: String
  public let short: String

  public var silent: Bool { rawValue == "none" }

  private init(_ choice: ReminderChoices.Choice) {
    rawValue = choice.id
    label = choice.label
    short = choice.short
  }

  public init?(rawValue: String) {
    guard let choice = Contract.shared.reminders.choices.first(where: { $0.id == rawValue }) else { return nil }

    self.init(choice)
  }

  public static var allCases: [EventReminder] { Contract.shared.reminders.choices.map(EventReminder.init) }

  public static var standard: EventReminder { EventReminder(Contract.shared.reminders.default) }

  public static func defaultLabel(allDay: Bool, fallback: String?) -> String {
    allDay ? "Morning of" : (fallback.flatMap(EventReminder.init) ?? standard).label
  }

  public static func choices(allDay: Bool, fallback: String?) -> [(value: EventReminder?, name: String)] {
    [(nil, "Default (\(defaultLabel(allDay: allDay, fallback: fallback).lowercased()))")]
      + allCases.map { (Optional($0), $0.label) }
  }
}

extension VisorClient {
  private static func eventPath(_ id: String, _ rest: String = "") -> String { "/api/calendar/\(escape(id))\(rest)" }

  public func save(_ event: VisorEvent?, _ body: [String: JSONValue]) async throws {
    try await send(event.map { Self.eventPath($0.id, "/edit") } ?? "/api/calendar", body)
  }

  public func addGoogleEvent(calendar calendarID: String, _ body: [String: JSONValue]) async throws {
    var body = body

    body["links"] = nil
    body["calendar"] = .string(calendarID)
    try await send("/api/calendar/google-events", body)
  }

  public func remind(_ event: ExternalEvent, _ reminder: EventReminder?) async throws {
    guard let at = event.time.startDate ?? event.time.start else { return }

    try await send(
      "/api/calendar/external-reminders",
      ["id": .string(event.id), "at": .string(at), "reminder": reminder.map { .string($0.rawValue) } ?? .null]
        as [String: JSONValue])
  }

  public func event(_ id: String) async throws -> VisorEvent { try await get(Self.eventPath(id)) }

  public func delete(_ event: VisorEvent) async throws {
    try await send(Self.eventPath(event.id, "/delete"), ["revision": event.revision])
  }

  public func relink(_ id: String, field: String, value: String, set: Bool) async throws {
    let stored = try await get(Self.eventPath(id), as: JSONValue.self)

    if let body = VisorEvent.relinked(stored, field: field, value: value, set: set) {
      try await send(Self.eventPath(id, "/edit"), body)
    }
  }

  public func events(linkedTo todo: OwnerTodo) async throws -> [VisorEvent] {
    try await get("/api/calendar/todos/\(Self.escape(todo.id))")
  }
}
