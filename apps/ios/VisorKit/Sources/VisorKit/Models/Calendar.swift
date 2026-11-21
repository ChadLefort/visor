import Foundation

/// When an event happens: instants for a timed one, dates with an exclusive end for an all-day one.
public struct CalendarTime: Decodable, Sendable, Hashable {
  public let kind: String
  public let start: String?
  public let end: String?
  public let startDate: String?
  public let endDate: String?
  public let timeZone: String?

  public var allDay: Bool { kind == "all-day" }

  /// When it starts and ends, an all-day event's in the phone's own day.
  public var interval: (start: Date, end: Date)? {
    if allDay {
      guard let start = startDate.flatMap(Self.day), let end = endDate.flatMap(Self.day) else { return nil }

      return (start, end)
    }

    guard let start = start.flatMap(ISO8601.date), let end = end.flatMap(ISO8601.date) else { return nil }

    return (start, end)
  }

  static func day(_ text: String) -> Date? {
    let parts = text.split(separator: "-").compactMap { Int($0) }

    guard parts.count == 3 else { return nil }

    return Calendar.current.date(from: DateComponents(year: parts[0], month: parts[1], day: parts[2]))
  }
}

/// One of Visor's own events, which the owner can change.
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
  /// When it reminds the owner, which the phone keeps as Visor set it.
  public let reminder: JSONValue?
  public let revision: Int
}

/// An event from Home Assistant's or Google's calendars, read-only in Visor.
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
  /// Where a Google event opens in Google Calendar.
  public let link: String?
}

/// Every calendar Visor shows for a range, from `GET /api/calendar/sources`.
public struct CalendarSources: Decodable, Sendable, Hashable {
  /// Where to read the days from `start` up to `end`, in this phone's time zone.
  public static func path(from start: Date, to end: Date) -> String {
    VisorClient.path(
      "/api/calendar/sources",
      ["start": day(start), "end": day(end), "timeZone": TimeZone.current.identifier])
  }

  /// A day as the server writes one, like 2026-11-21.
  public static func day(_ date: Date) -> String {
    let parts = Calendar.current.dateComponents([.year, .month, .day], from: date)

    return String(format: "%04d-%02d-%02d", parts.year ?? 0, parts.month ?? 0, parts.day ?? 0)
  }

  public let events: [VisorEvent]
  public let home: [ExternalEvent]
  public let homeError: String?
  public let google: [ExternalEvent]?
  public let googleError: String?
}

/// An event as the agenda lists it, whichever calendar it's from.
public struct Occurrence: Sendable, Hashable, Identifiable {
  public enum Source: Sendable, Hashable {
    case visor(VisorEvent)
    case home(ExternalEvent)
    case google(ExternalEvent)
  }

  public let source: Source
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

  public var calendarName: String {
    switch source {
    case .visor: "Visor"
    case .home(let event), .google(let event): event.calendar.name
    }
  }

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

  /// Every source's events in one list, earliest first, all-day ones before timed ones on a day.
  public static func all(_ sources: CalendarSources) -> [Occurrence] {
    var all: [Occurrence] = []

    func add(_ source: Source, _ time: CalendarTime) {
      if let interval = time.interval {
        all.append(Occurrence(source: source, start: interval.start, end: interval.end, allDay: time.allDay))
      }
    }

    for event in sources.events { add(.visor(event), event.time) }

    for event in sources.home { add(.home(event), event.time) }

    for event in sources.google ?? [] { add(.google(event), event.time) }

    return all.sorted { ($0.start, $0.allDay ? 0 : 1) < ($1.start, $1.allDay ? 0 : 1) }
  }

  /// Whether it's on a day, an event running over midnight counting on both.
  public func on(_ day: Date, calendar: Calendar = .current) -> Bool {
    let start = calendar.startOfDay(for: day)

    guard let end = calendar.date(byAdding: .day, value: 1, to: start) else { return false }

    return self.start < end && self.end > start
  }
}
