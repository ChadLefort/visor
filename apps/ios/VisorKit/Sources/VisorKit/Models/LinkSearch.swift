import Foundation

public struct SearchRules: Decodable, Sendable {
  let waitMs: Int
  let min: Int
  let suggested: Int
  let eventsBefore: Int
  let eventsAfter: Int
  let mentionWaitMs: Int

  public static var mentionPause: Duration { .milliseconds(Contract.shared.search.mentionWaitMs) }
}

/// What the link picker asks the server for, as the web's `useLinkSearch` does. Each search costs a
/// Jira request or a gh process, so it waits for a pause and a few letters, as the palette's does.
public enum LinkSearch {
  public static var pause: Duration { .milliseconds(Contract.shared.search.waitMs) }
  static var least: Int { Contract.shared.search.min }

  public static func term(_ query: String) -> String {
    let term = query.trimmingCharacters(in: .whitespacesAndNewlines)

    return term.count >= least ? term : ""
  }

  static func typedKey(_ term: String) -> String? {
    let key = term.uppercased()

    return JiraKey.matches(key) ? key : nil
  }

  public static func ticketsPath(_ term: String) -> String {
    term.isEmpty ? "/api/jira/issues/suggestions" : VisorClient.path("/api/jira/issues/search", ["q": term])
  }

  public static func pulls(_ term: String) -> PullSource {
    if term.isEmpty { return .mine }

    if let key = typedKey(term) { return .ticket(key) }

    return .search(term)
  }

  public enum PullSource: Sendable, Equatable {
    case mine
    case ticket(String)
    case search(String)

    public var path: String {
      switch self {
      case .mine: "/api/github/pulls"
      case .ticket(let key): "/api/github/tickets/\(VisorClient.escape(key))/pulls"
      case .search(let term): VisorClient.path("/api/github/pulls/search", ["q": term])
      }
    }

    public var limit: Int {
      if case .ticket = self { return .max }

      return LinkGroup.suggested
    }
  }

  public static func eventsPath(around now: Date = .now, calendar: Calendar = .current) -> String {
    let search = Contract.shared.search
    let today = calendar.startOfDay(for: now)
    let start = calendar.date(byAdding: .day, value: -search.eventsBefore, to: today) ?? today
    let end = calendar.date(byAdding: .day, value: search.eventsAfter, to: today) ?? today

    return CalendarSources.path(from: start, to: end)
  }

  public static func nearest(_ sources: CalendarSources, to now: Date = .now) -> [PlanningEvent] {
    sources.events.map(PlanningEvent.init).enumerated()
      .sorted { a, b in
        let distance = { (event: PlanningEvent) in abs((event.starts ?? .distantPast).timeIntervalSince(now)) }

        return (distance(a.element), a.offset) < (distance(b.element), b.offset)
      }
      .map(\.element)
  }
}

public struct OwnPulls: Decodable, Sendable {
  public let authored: [PullResult]
}
