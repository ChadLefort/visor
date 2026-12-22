import Foundation

public struct TicketChecks: Decodable, Sendable, Hashable {
  public struct Run: Decodable, Sendable, Hashable, Identifiable {
    public let id: Int
    public let name: String
    public let state: GithubCheckState
    public let finished: Bool
    public let link: TicketLinks.Link
  }

  // oxlint-disable-next-line visor/comments -- GitHub's commit status API predates check runs
  /// A commit status that isn't a workflow run, as GitHub's older checks report.
  public struct Status: Decodable, Sendable, Hashable, Identifiable {
    public let context: String
    public let state: String

    public var id: String { context }
  }

  public let runs: [Run]
  public let checks: [Status]

  public var passed: Int { runs.count { $0.state == .passed } }
}

extension VisorClient {
  public func ticketChecks(_ key: String) async throws -> TicketChecks {
    try await get(Self.conversationPath(key, "ci"))
  }
}
