import Foundation

public struct CalendarTime: Decodable, Sendable, Hashable {
  public let kind: String
  public let start: String?
  public let end: String?
  public let startDate: String?
  public let endDate: String?
  public let timeZone: String?

  public var allDay: Bool { kind == "all-day" }

  public var interval: (start: Date, end: Date)? {
    if allDay {
      guard let start = startDate.flatMap(ISO8601.day), let end = endDate.flatMap(ISO8601.day) else { return nil }

      return (start, end)
    }

    guard let start = start.flatMap(ISO8601.date), let end = end.flatMap(ISO8601.date) else { return nil }

    return (start, end)
  }
}

public struct VisorEvent: Decodable, Sendable, Hashable, Identifiable {
  public struct Links: Decodable, Sendable, Hashable {
    public var todoIds: [String]?
    public var conversationKeys: [String]?
    public var urls: [String]?

    public init(todoIds: [String]? = nil, conversationKeys: [String]? = nil, urls: [String]? = nil) {
      self.todoIds = todoIds
      self.conversationKeys = conversationKeys
      self.urls = urls
    }
  }

  public let id: String
  public let title: String
  public let body: String
  public let location: String?
  public let time: CalendarTime
  public let links: Links?
  public let reminder: String?
  public let revision: Int
}

public struct ExternalEvent: Decodable, Sendable, Hashable, Identifiable {
  public struct Source: Decodable, Sendable, Hashable {
    public let id: String
    public let name: String
  }

  public let id: String
  public let calendar: Source
  public let title: String
  public let location: String?
  public let description: String?
  public let time: CalendarTime
  public let link: String?
}

public struct CalendarSources: Decodable, Sendable, Hashable {
  public static func path(from start: Date, to end: Date) -> String {
    VisorClient.path(
      "/api/calendar/sources",
      ["start": ISO8601.day(start), "end": ISO8601.day(end), "timeZone": TimeZone.current.identifier])
  }

  public let events: [VisorEvent]
  public let home: [ExternalEvent]
  public let homeError: String?
  public let google: [ExternalEvent]?
  public let googleError: String?
  public let reminder: String?
}

public struct CalendarInfo: Decodable, Sendable, Hashable {
  public struct Style: Decodable, Sendable, Hashable {
    public let color: String?
  }

  public let key: String
  public let name: String
  public let color: String?
  public let style: Style?
  public let source: String?
  public let writable: Bool?
  public let hidden: Bool?

  public var googleID: String? { source == "google" ? String(key.dropFirst("google:".count)) : nil }

  public static func isHidden(_ key: String, in hidden: Set<String>) -> Bool {
    hidden.contains(key) || hidden.contains(String(key.prefix { $0 != ":" }))
  }

  public static func hidden(
    _ current: [String], showing key: String, _ shown: Bool, calendars: [CalendarInfo]
  )
    -> [String]
  {
    guard shown else { return current.contains(key) ? current : current + [key] }

    let source = calendars.first { $0.key == key }?.source ?? String(key.prefix { $0 != ":" })
    var next = current.filter { $0 != key }

    if next.contains(source), source != key {
      next.removeAll { $0 == source }
      next += calendars.filter { $0.source == source && $0.key != key && !next.contains($0.key) }.map(\.key)
    }

    return next
  }
}

public struct CalendarList: Decodable, Sendable, Hashable {
  public let calendars: [CalendarInfo]
  public let newEvents: String?

  public init(calendars: [CalendarInfo] = [], newEvents: String? = nil) {
    self.calendars = calendars
    self.newEvents = newEvents
  }

  public var writable: [CalendarInfo] {
    let writable = calendars.filter { $0.writable == true && ($0.source == "pi" || $0.source == "google") }

    return writable.count > 1 ? writable : []
  }
}

public enum CalendarTint: Sendable, Hashable {
  case named(String)
  case source(String)

  public static func of(key: String, color: String?, style: CalendarInfo.Style?) -> CalendarTint {
    if let named = style?.color { return .named(named) }

    if let color { return .source(color) }

    return .named(hashed(key))
  }

  static func hashed(_ key: String) -> String {
    let picked = Contract.shared.pickedCalendarColors
    let hash = key.unicodeScalars.reduce(UInt32(0)) { $0 &* 31 &+ $1.value }

    return picked[Int(hash % UInt32(picked.count))]
  }
}

public struct Occurrence: Sendable, Hashable, Identifiable {
  public enum Source: Sendable, Hashable {
    case visor(VisorEvent)
    case home(ExternalEvent)
    case google(ExternalEvent)

    var calendarKey: String {
      switch self {
      case .visor: "pi"
      case .home(let event): "home-assistant:\(event.calendar.id)"
      case .google(let event): "google:\(event.calendar.id)"
      }
    }
  }

  public let source: Source
  public let tint: CalendarTint
  public let start: Date
  public let end: Date
  public let allDay: Bool

  public var id: String {
    switch source {
    case .visor(let event): "visor:\(event.id)"
    case .home(let event): "home:\(event.id)"
    case .google(let event): "google:\(event.id)"
    }
  }

  public var title: String {
    switch source {
    case .visor(let event): event.title
    case .home(let event), .google(let event): event.title
    }
  }

  public var startTime: String { allDay ? "All day" : start.formatted(date: .omitted, time: .shortened) }

  public var calendarName: String {
    switch source {
    case .visor: "Visor"
    case .home(let event), .google(let event): event.calendar.name
    }
  }

  public var calendarKey: String { source.calendarKey }

  public var location: String? {
    switch source {
    case .visor(let event): event.location
    case .home(let event), .google(let event): event.location
    }
  }

  public var notes: String? {
    switch source {
    case .visor(let event): event.body.isEmpty ? nil : event.body
    case .home(let event), .google(let event): event.description
    }
  }

  public static func all(_ sources: CalendarSources, calendars: [CalendarInfo] = []) -> [Occurrence] {
    let byKey = Dictionary(calendars.map { ($0.key, $0) }) { first, _ in first }
    var all: [Occurrence] = []

    func add(_ source: Source, _ time: CalendarTime) {
      guard let interval = time.interval else { return }

      let key = source.calendarKey
      let tint: CalendarTint =
        if case .visor = source { .named("blue") } else {
          .of(key: key, color: byKey[key]?.color, style: byKey[key]?.style)
        }

      all.append(Occurrence(source: source, tint: tint, start: interval.start, end: interval.end, allDay: time.allDay))
    }

    for event in sources.events { add(.visor(event), event.time) }

    for event in sources.home { add(.home(event), event.time) }

    for event in sources.google ?? [] { add(.google(event), event.time) }

    return all.sorted { ($0.start, $0.allDay ? 0 : 1) < ($1.start, $1.allDay ? 0 : 1) }
  }

  public func on(_ day: Date, calendar: Calendar = .current) -> Bool {
    let start = calendar.startOfDay(for: day)

    guard let end = calendar.date(byAdding: .day, value: 1, to: start) else { return false }

    return self.start < end && self.end > start
  }
}

extension VisorClient {
  public func calendars() async throws -> CalendarList { try await get("/api/calendar/calendars") }

  public func changeHiddenCalendars(_ change: ([String]) -> [String]) async throws {
    let current = try await settings()
    let next = change(current.settings["hiddenCalendars"]?.array?.compactMap(\.string) ?? [])
    var settings = current.settings

    settings["hiddenCalendars"] = next.isEmpty ? nil : .array(next.map(JSONValue.string))
    _ = try await save(SettingsSnapshot(settings: settings, revision: current.revision))
  }

  public func calendar(from start: Date, to end: Date) async throws -> CalendarSources {
    try await get(CalendarSources.path(from: start, to: end))
  }
}
