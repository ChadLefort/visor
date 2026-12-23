import Foundation
import VisorKit

@Observable
@MainActor
final class LinkSearchModel {
  private var tickets: [TicketResult] = []
  private var pulls: [PullResult] = []
  private var events: [PlanningEvent]?
  private var searched: String?
  private(set) var problem: String?

  func searching(_ query: String) -> Bool { searched != LinkSearch.term(query) }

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

    guard !Task.isCancelled, term != searched else { return }

    guard offer.work else {
      searched = term

      return
    }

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
