import Foundation

/// How long a search waits after the last key, the fewest letters it searches for, how many of a
/// kind the link picker suggests, the days of events it offers around today, and how long an `@`
/// mention waits.
public struct SearchRules: Decodable, Sendable {
  let waitMs: Int
  let min: Int
  let suggested: Int
  let eventsBefore: Int
  let eventsAfter: Int
  let mentionWaitMs: Int

  /// How long a mention's search waits after the last key, as the web composer's does.
  public static var mentionPause: Duration { .milliseconds(Contract.shared.search.mentionWaitMs) }
}

/// What the link picker asks the server for, as the web's `useLinkSearch` does. Each search costs a
/// Jira request or a gh process, so it waits for a pause and a few letters, as the palette's does.
public enum LinkSearch {
  public static var pause: Duration { .milliseconds(Contract.shared.search.waitMs) }
  static var least: Int { Contract.shared.search.min }

  /// What's searched for: what's typed once it's a few letters long, or nothing, for suggestions.
  public static func term(_ query: String) -> String {
    let term = query.trimmingCharacters(in: .whitespacesAndNewlines)

    return term.count >= least ? term : ""
  }

  /// A Jira key typed in any case, as Jira writes it.
  static func typedKey(_ term: String) -> String? {
    let key = term.uppercased()

    return JiraKey.matches(key) ? key : nil
  }

  /// The board's tickets before typing, then a search's.
  public static func ticketsPath(_ term: String) -> String {
    term.isEmpty ? "/api/jira/issues/board" : VisorClient.path("/api/jira/issues/search", ["q": term])
  }

  /// Where pull requests come from: the owner's own before typing, then every one whose title or
  /// branch names a typed Jira key, so a ticket's can all be linked at once, or else a search's.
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

  /// Events a link is likely to mean: the last month's and the next three months'.
  public static func eventsPath(around now: Date = .now, calendar: Calendar = .current) -> String {
    let search = Contract.shared.search
    let today = calendar.startOfDay(for: now)
    let start = calendar.date(byAdding: .day, value: -search.eventsBefore, to: today) ?? today
    let end = calendar.date(byAdding: .day, value: search.eventsAfter, to: today) ?? today

    return CalendarSources.path(from: start, to: end)
  }

  /// Visor's own events, which are the ones that keep links, nearest to now first.
  public static func nearest(_ sources: CalendarSources, to now: Date = .now) -> [PlanningEvent] {
    sources.events.map(PlanningEvent.init).enumerated()
      .sorted { a, b in
        let distance = { (event: PlanningEvent) in abs((event.starts ?? .distantPast).timeIntervalSince(now)) }

        return (distance(a.element), a.offset) < (distance(b.element), b.offset)
      }
      .map(\.element)
  }
}

/// The owner's pull requests as `/api/github/pulls` lists them, of which the picker suggests theirs.
public struct OwnPulls: Decodable, Sendable {
  public let authored: [PullResult]
}
