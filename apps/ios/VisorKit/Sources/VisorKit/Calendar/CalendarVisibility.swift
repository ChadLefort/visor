public struct CalendarGroup: Sendable, Hashable, Identifiable {
  public let source: CalendarSourceRule
  public let calendars: [CalendarInfo]

  public var id: String { source.id }
}

extension CalendarList {
  public var groups: [CalendarGroup] {
    CalendarSourceRule.all.compactMap { source in
      let listed = calendars.filter { $0.source == source.id }

      return listed.isEmpty ? nil : CalendarGroup(source: source, calendars: listed)
    }
  }

  // oxlint-disable-next-line visor/comments -- the server's fallback, which the phone can't see
  /// The server sends a new event to Visor instead of a calendar whose whole source is hidden.
  public func newEventChoices(hidden: Set<String>) -> [CalendarInfo] {
    calendars.filter { $0.writable == true && !hidden.contains($0.source ?? "") }
  }

  public static func hidden(_ keys: [String], key: String, shown: Bool) -> [String] {
    if shown { return keys.filter { $0 != key } }

    return keys.contains(key) ? keys : keys + [key]
  }

  public static func styles(
    _ current: [String: JSONValue]?, key: String, style: CalendarInfo.Style
  ) -> [String: JSONValue]? {
    var next = current ?? [:]
    var entry: [String: JSONValue] = [:]

    if let color = style.color { entry["color"] = .string(color) }

    if let icon = style.icon { entry["icon"] = .string(icon) }

    if entry.isEmpty { next.removeValue(forKey: key) } else { next[key] = .object(entry) }

    return next.isEmpty ? nil : next
  }
}

public struct CalendarSourceRule: Decodable, Sendable, Hashable {
  public let id: String
  public let name: String
  public let hideable: Bool
  public let styled: Bool
  public let writes: String

  public static var all: [CalendarSourceRule] { Contract.shared.calendarSources }
}
