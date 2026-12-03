import Foundation

public struct GithubReviewerCandidate: Decodable, Sendable, Hashable, Identifiable {
  public let login: String
  public let avatar: String?
  public let suggested: Bool

  public var id: String { login }
}

public enum GithubLabelAction: String, Sendable { case add, remove }

public enum GithubReviewerAction: String, Sendable { case request, remove }

extension GithubPullDetail {
  public var reviewerChoices: (chosen: Set<String>, taken: Set<String>) {
    GithubReviewer.choices(reviewers, author: pull.author)
  }
}

extension GithubReviewer {
  static func choices(_ reviewers: [GithubReviewer], author: String) -> (chosen: Set<String>, taken: Set<String>) {
    var chosen = Set<String>()
    var taken: Set = [author]

    for reviewer in reviewers {
      if reviewer.state == .requested && reviewer.team == nil {
        chosen.insert(reviewer.login)
      } else {
        taken.insert(reviewer.login)
      }
    }

    return (chosen, taken)
  }
}

public struct GithubReviewComment: Encodable, Sendable, Hashable, Identifiable {
  public enum Side: String, Encodable, Sendable { case old, new }

  public let id: UUID
  public let path: String
  public let side: Side
  public let line: Int
  public var body: String

  public init(path: String, side: Side, line: Int, body: String) {
    id = UUID()
    self.path = path
    self.side = side
    self.line = line
    self.body = body
  }

  public static func place(of line: PatchFile.Line) -> (side: Side, line: Int)? {
    if line.kind == .removed { return line.old.map { (.old, $0) } }

    return line.new.map { (.new, $0) }
  }

  private enum CodingKeys: String, CodingKey { case path, side, start, end, body }

  public func encode(to encoder: any Encoder) throws {
    var container = encoder.container(keyedBy: CodingKeys.self)

    try container.encode(path, forKey: .path)
    try container.encode(side, forKey: .side)
    try container.encode(line, forKey: .start)
    try container.encode(line, forKey: .end)
    try container.encode(body, forKey: .body)
  }
}

extension VisorClient {
  public func labels(_ repository: String) async throws -> [GithubLabel] {
    try await get(Self.repositoryPath("repos", repository, "/labels"))
  }

  public func changeLabel(_ repository: String, _ number: Int, _ action: GithubLabelAction, name: String) async throws {
    try await send(Self.pullPath(repository, number, "/labels"), ["action": action.rawValue, "name": name])
  }

  public func reviewerCandidates(
    _ repository: String, _ number: Int, query: String
  ) async throws
    -> [GithubReviewerCandidate]
  {
    try await get(Self.path(Self.pullPath(repository, number, "/reviewer-candidates"), ["q": query]))
  }

  public func changeReviewer(
    _ repository: String, _ number: Int, _ action: GithubReviewerAction, login: String, team: String?
  ) async throws {
    nonisolated struct Change: Encodable {
      let action: String
      let login: String
      let team: String?
    }

    try await send(
      Self.pullPath(repository, number, "/reviewers"), Change(action: action.rawValue, login: login, team: team))
  }

  public func describePull(_ repository: String, _ number: Int, body: String) async throws {
    try await send(Self.pullPath(repository, number, "/description"), ["body": body])
  }
}
