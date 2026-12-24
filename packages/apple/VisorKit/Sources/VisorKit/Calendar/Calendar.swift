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
  public let reminder: String?
}

public struct CalendarSources: Decodable, Sendable, Hashable {
  public static func path(from start: Date, to end: Date) -> String {
    rangePath("/api/calendar/sources", from: start, to: end)
  }

  static func rangePath(_ base: String, from start: Date, to end: Date) -> String {
    VisorClient.path(
      base, ["start": ISO8601.day(start), "end": ISO8601.day(end), "timeZone": TimeZone.current.identifier])
  }

  public let events: [VisorEvent]
  public let home: [ExternalEvent]
  public let homeError: String?
  public let google: [ExternalEvent]?
  public let googleError: String?
  public let reminder: String?
  let reading: Bool?
}

public struct CalendarInfo: Decodable, Sendable, Hashable {
  public struct Style: Decodable, Sendable, Hashable {
    public let color: String?
    public let icon: String?

    public init(color: String? = nil, icon: String? = nil) {
      self.color = color
      self.icon = icon
    }

    public var mark: CalendarIcon? { icon.flatMap(CalendarIcon.init(rawValue:)) }
  }

  public let key: String
  public let name: String
  public let color: String?
  public let style: Style?
  public let source: String?
  public let writable: Bool?
  public let hidden: Bool?

  public var googleID: String? { source == "google" ? String(key.dropFirst("google:".count)) : nil }
  public var defaultIcon: CalendarIcon { CalendarIcon.inferred(from: name) }
  public var resolvedIcon: CalendarIcon { style?.mark ?? defaultIcon }
  public var defaultTint: CalendarTint { CalendarTint.of(key: key, color: color, style: nil) }
  public var resolvedTint: CalendarTint { CalendarTint.of(key: key, color: color, style: style) }
}

public struct CalendarList: Decodable, Sendable, Hashable {
  public let calendars: [CalendarInfo]
  public let newEvents: String?
  public let errors: [String]?

  public init(calendars: [CalendarInfo] = [], newEvents: String? = nil, errors: [String]? = nil) {
    self.calendars = calendars
    self.newEvents = newEvents
    self.errors = errors
  }

  public var writable: [CalendarInfo] {
    let writable = calendars.filter { $0.writable == true && ($0.source == "pi" || $0.source == "google") }

    return writable.count > 1 ? writable : []
  }
}

public enum CalendarIcon: String, Sendable, CaseIterable {
  case calendar, cake, trash, recycle, party, users, user, briefcase, school, trophy, plane, health, pet, receipt
  case church

  private static let words: [String: CalendarIcon] = {
    var map: [String: CalendarIcon] = [:]

    for icon in allCases {
      for word in Contract.shared.calendarIconWords[icon.rawValue] ?? [] { map[word] = icon }
    }

    return map
  }()

  public static func inferred(from name: String) -> CalendarIcon {
    for raw in name.lowercased().split(whereSeparator: { !$0.isASCII || !$0.isLetter }) {
      let word = String(raw)

      if let icon = words[word] { return icon }

      if word.hasSuffix("s"), let icon = words[String(word.dropLast())] { return icon }

      if word.hasSuffix("es"), let icon = words[String(word.dropLast(2))] { return icon }
    }

    return .calendar
  }
}

public struct CalendarMark: Decodable, Sendable, Hashable {
  public let icon: CalendarIcon
  public let tint: CalendarTint

  private enum CodingKeys: String, CodingKey {
    case icon, color
  }

  private struct Picked: Decodable {
    let named: String?
    let source: String?
  }

  public init(from decoder: any Decoder) throws {
    let container = try decoder.container(keyedBy: CodingKeys.self)
    let picked = try container.decode(Picked.self, forKey: .color)

    icon = CalendarIcon(rawValue: try container.decode(String.self, forKey: .icon)) ?? .calendar

    if let named = picked.named {
      tint = .named(named)
    } else if let source = picked.source {
      tint = .source(source)
    } else {
      throw DecodingError.dataCorruptedError(forKey: .color, in: container, debugDescription: "A color names neither.")
    }
  }
}

public enum CalendarTint: Sendable, Hashable {
  case named(String)
  case source(String)

  public static var allColors: [String] { Contract.shared.calendarColors }

  public static var visorEvent: CalendarTint { .named("blue") }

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
  private static let plannedLength: TimeInterval = 30 * 60

  public enum Source: Sendable, Hashable {
    case visor(VisorEvent)
    case home(ExternalEvent)
    case google(ExternalEvent)
    case planned(PlannedItem.Kind, PlannedItem)

    var calendarKey: String? {
      switch self {
      case .visor: "pi"
      case .home(let event): "home-assistant:\(event.calendar.id)"
      case .google(let event): "google:\(event.calendar.id)"
      case .planned: nil
      }
    }
  }

  public let source: Source
  public let tint: CalendarTint
  public let start: Date
  public let end: Date
  public let allDay: Bool
  let day: Date?

  public var id: String {
    switch source {
    case .visor(let event): "visor:\(event.id)"
    case .home(let event): "home:\(event.id)"
    case .google(let event): "google:\(event.id)"
    case .planned(_, let item): "planned:\(item.id)"
    }
  }

  public var title: String {
    switch source {
    case .visor(let event): event.title
    case .home(let event), .google(let event): event.title
    case .planned(_, let item): item.title
    }
  }

  public var startTime: String { allDay ? "All day" : start.formatted(date: .omitted, time: .shortened) }

  public var calendarName: String {
    switch source {
    case .visor: "Visor"
    case .home(let event), .google(let event): event.calendar.name
    case .planned(let kind, _): kind.label
    }
  }

  public var calendarKey: String? { source.calendarKey }

  /// The reminder chosen for this event alone, none when it takes the owner's default.
  public var reminder: EventReminder? {
    switch source {
    case .visor(let event): event.reminder.flatMap(EventReminder.init)
    case .home(let event), .google(let event): event.reminder.flatMap(EventReminder.init)
    case .planned: nil
    }
  }

  public var filterKeys: [String] {
    if case .planned(let kind, _) = source { return kind.filterKeys }

    return calendarKey.map { [$0] } ?? []
  }

  public var location: String? {
    switch source {
    case .visor(let event): event.location
    case .home(let event), .google(let event): event.location
    case .planned(_, let item): item.runs?.label
    }
  }

  public var notes: String? {
    switch source {
    case .visor(let event): event.body.isEmpty ? nil : event.body
    case .home(let event), .google(let event): event.description
    case .planned: nil
    }
  }

  public static func all(
    _ sources: CalendarSources, calendars: [CalendarInfo] = [], planned: [PlannedItem] = []
  ) -> [Occurrence] {
    let byKey = Dictionary(calendars.map { ($0.key, $0) }) { first, _ in first }
    var all: [Occurrence] = []

    func add(_ source: Source, _ time: CalendarTime) {
      guard let interval = time.interval else { return }

      let key = source.calendarKey ?? ""
      let tint: CalendarTint =
        if case .visor = source { .visorEvent } else {
          .of(key: key, color: byKey[key]?.color, style: byKey[key]?.style)
        }

      all.append(
        Occurrence(
          source: source, tint: tint, start: interval.start, end: interval.end, allDay: time.allDay, day: nil))
    }

    for event in sources.events { add(.visor(event), event.time) }

    for event in sources.home { add(.home(event), event.time) }

    for event in sources.google ?? [] { add(.google(event), event.time) }

    for item in planned {
      guard let kind = item.kind, let at = ISO8601.date(item.at), let day = ISO8601.day(item.day) else { continue }

      all.append(
        Occurrence(
          source: .planned(kind, item), tint: kind.tint, start: at, end: at.addingTimeInterval(Self.plannedLength),
          allDay: false, day: day))
    }

    return all.sorted { ($0.start, $0.allDay ? 0 : 1) < ($1.start, $1.allDay ? 0 : 1) }
  }

  public func on(_ day: Date, calendar: Calendar = .current) -> Bool {
    if let planned = self.day { return calendar.isDate(planned, inSameDayAs: day) }

    let start = calendar.startOfDay(for: day)

    guard let end = calendar.date(byAdding: .day, value: 1, to: start) else { return false }

    return self.start < end && self.end > start
  }
}
