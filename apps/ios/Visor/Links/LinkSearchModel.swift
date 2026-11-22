import Foundation
import VisorKit

/// What the link picker's searches found: the board's tickets and the owner's pull requests before
/// anything is typed, a search's once a few letters are, and Visor's events around now, read once.
/// A read that fails leaves its kind empty, as the web's does, and says why.
@Observable
@MainActor
final class LinkSearchModel {
  private var tickets: [TicketResult] = []
  private var pulls: [PullResult] = []
  private var events: [PlanningEvent]?
  /// The term the tickets and pull requests are for, so a new one waits for its pause.
  private var searched: String?
  private(set) var searching = false
  /// Why the last search couldn't read something, so an empty result isn't taken for no matches.
  private(set) var problem: String?

  func found(_ offer: LinkOffer, projects: [Project]?) -> FoundLinks {
    FoundLinks(
      tickets: tickets, pulls: pulls, events: events ?? [], projects: offer.projects ? projects ?? [] : [])
  }

  func run(_ query: String, offer: LinkOffer, client: VisorClient?) async {
    guard let client else { return }

    let term = LinkSearch.term(query)

    if term != searched { problem = nil }

    if offer.events, events == nil {
      events = await reading(client) { try await client.get(LinkSearch.eventsPath(), as: CalendarSources.self) }
        .map { LinkSearch.nearest($0) }
    }

    guard offer.work, term != searched else {
      searching = false

      return
    }

    searching = true

    defer { if !Task.isCancelled { searching = false } }

    if !term.isEmpty {
      do { try await Task.sleep(for: LinkSearch.pause) } catch { return }
    }

    let source = LinkSearch.pulls(term)

    async let issues = reading(client) { try await client.get(LinkSearch.ticketsPath(term), as: [TicketResult].self) }
    async let found: [PullResult] = offer.pulls ? pulls(source, client: client) : []

    let (readTickets, readPulls) = await (issues, found)

    guard !Task.isCancelled else { return }

    tickets = Array((readTickets ?? []).prefix(LinkGroup.suggested))
    pulls = Array(readPulls.prefix(source.limit))
    searched = term
  }

  private func pulls(_ source: LinkSearch.PullSource, client: VisorClient) async -> [PullResult] {
    if source == .mine {
      return await reading(client) { try await client.get(source.path, as: OwnPulls.self) }?.authored ?? []
    }

    return await reading(client) { try await client.get(source.path, as: [PullResult].self) } ?? []
  }

  private func reading<Value>(_ client: VisorClient, _ read: () async throws -> Value) async -> Value? {
    do {
      return try await read()
    } catch {
      if let failure = VisorError.reaching(client.host, failed: error) { problem = failure.message }

      return nil
    }
  }
}
