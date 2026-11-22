import Foundation

extension VisorEvent {
  /// A timed event lasts at least this long, so it never ends where it starts.
  static let shortest: TimeInterval = 300

  /// The body of `/api/calendar` for a new event, or of `/api/calendar/<id>/edit` for `event`, which
  /// sets the whole event: what the phone edits, its links as picked, and the reminder it doesn't
  /// sent back as it was.
  public static func edit(
    _ event: VisorEvent?, title: String, notes: String, location: String, allDay: Bool, start: Date, end: Date,
    links: Links? = nil, zone: TimeZone = .current
  ) -> [String: JSONValue] {
    var body: [String: JSONValue] = [
      "title": .string(title.trimmingCharacters(in: .whitespaces)), "body": .string(notes),
      "time": time(allDay: allDay, start: start, end: end, zone: zone),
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

    if let reminder = event?.reminder { body["reminder"] = reminder }

    if let event { body["revision"] = .number(Double(event.revision)) }

    return body
  }

  /// An event as `/api/calendar/<id>` reads it, as the body of its `/edit` with one chat or todo linked
  /// to it or taken off, as the web's `linkEvent` writes it back whole.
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
  /// one's instants in the owner's zone.
  static func time(allDay: Bool, start: Date, end: Date, zone: TimeZone) -> JSONValue {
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
      "timeZone": .string(zone.identifier),
    ])
  }
}

extension VisorClient {
  private static func eventPath(_ id: String, _ rest: String = "") -> String { "/api/calendar/\(escape(id))\(rest)" }

  /// Saves a body from `VisorEvent.edit`: a new event, or a change to `event`.
  public func save(_ event: VisorEvent?, _ body: [String: JSONValue]) async throws {
    try await send(event.map { Self.eventPath($0.id, "/edit") } ?? "/api/calendar", body)
  }

  public func event(_ id: String) async throws -> VisorEvent { try await get(Self.eventPath(id)) }

  public func delete(_ event: VisorEvent) async throws {
    try await send(Self.eventPath(event.id, "/delete"), ["revision": event.revision])
  }

  /// Links a chat or todo to an event, or takes it off, writing the event back whole as the web does.
  public func relink(_ id: String, field: String, value: String, set: Bool) async throws {
    let stored = try await get(Self.eventPath(id), as: JSONValue.self)

    if let body = VisorEvent.relinked(stored, field: field, value: value, set: set) {
      try await send(Self.eventPath(id, "/edit"), body)
    }
  }

  /// The events a todo is linked to.
  public func events(linkedTo todo: OwnerTodo) async throws -> [VisorEvent] {
    try await get("/api/calendar/todos/\(Self.escape(todo.id))")
  }
}
