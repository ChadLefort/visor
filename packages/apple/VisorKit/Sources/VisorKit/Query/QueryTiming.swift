import Foundation

struct QueryTiming: Decodable, Sendable {
  let fresh: Duration?
  let every: Duration?

  private enum CodingKeys: String, CodingKey {
    case fresh, every
  }

  init(from decoder: any Decoder) throws {
    let container = try decoder.container(keyedBy: CodingKeys.self)

    fresh = try container.decodeIfPresent(Int.self, forKey: .fresh).map { .milliseconds($0) }
    every = try container.decodeIfPresent(Int.self, forKey: .every).map { .milliseconds($0) }
  }
}

struct QueryTimings: Decodable, Sendable {
  let standard, streamed, extensionPairing, lookups, installedTools, deployOptions, deployRuns, ciRuns, weather, usage,
    calendarEvents, botOverview, servers,
    conversation,
    jiraAssigned, githubPulls, githubClosedPulls, githubTicketPulls: QueryTiming
}

extension Duration {
  static var standardFreshness: Duration { Contract.shared.queryTiming.standard.fresh ?? .zero }
}
