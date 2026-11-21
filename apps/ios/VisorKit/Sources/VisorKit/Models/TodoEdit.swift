import Foundation

extension OwnerTodo {
  /// The body of `/api/todos/<id>/edit`, which sets the whole todo: the title, notes and due date the
  /// phone edits, and everything it doesn't sent back as it was.
  public func edit(title: String, notes: String, due: Date?, zone: TimeZone = .current) -> [String: JSONValue] {
    var body: [String: JSONValue] = [
      "title": .string(title.trimmingCharacters(in: .whitespacesAndNewlines)), "notes": .string(notes),
      "revision": .number(Double(revision)),
    ]

    if let due {
      body["dueAt"] = .string(ISO8601.string(due))
      body["timeZone"] = .string(timeZone ?? zone.identifier)
    }

    // A repeating todo needs its date, so it keeps its schedule only while it has one.
    if let schedule, due != nil { body["repeat"] = schedule }

    if let conversationKeys { body["conversationKeys"] = .array(conversationKeys.map(JSONValue.string)) }

    if let urls { body["urls"] = .array(urls.map(JSONValue.string)) }

    if let ticket { body["ticket"] = .string(ticket) }

    if let project { body["project"] = .string(project) }

    if let start { body["start"] = start }

    return body
  }
}
