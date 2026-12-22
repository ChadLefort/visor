import Foundation

extension GitHubService {
  private static func pullPath(_ repository: String, _ number: Int, _ rest: String) -> String {
    VisorClient.repositoryPath("pulls", repository, "/\(number)\(rest)")
  }

  private static func pullKey(_ repository: String, _ number: Int) -> QueryKey {
    root.appending("pull", repository, String(number))
  }

  private static func write(
    _ repository: String, _ number: Int, _ rest: String, _ body: some Encodable & Sendable
  )
    -> Mutation<Void>
  {
    Mutation { try await $0.send(pullPath(repository, number, rest), body) }
      .invalidating(pullKey(repository, number), pullsRoot, root.appending("ticket"))
  }

  public static func labels(_ repository: String) -> Query<[GithubLabel]> {
    .get(
      root.appending("labels", repository), VisorClient.repositoryPath("repos", repository, "/labels"),
      fresh: Contract.shared.queryTiming.lookups.fresh, saved: false)
  }

  public static func reviewerCandidates(
    _ repository: String, _ number: Int, query: String
  )
    -> Query<[GithubReviewerCandidate]>
  {
    .get(
      pullKey(repository, number).appending("reviewers", query),
      VisorClient.path(pullPath(repository, number, "/reviewer-candidates"), ["q": query]),
      fresh: Contract.shared.queryTiming.lookups.fresh, saved: false)
  }

  public static func pullChat(_ repository: String, _ number: Int, guided: Bool) -> Query<GithubPullChat> {
    .get(
      pullKey(repository, number).appending("chat", guided ? "guided" : "ask"),
      VisorClient.path(pullPath(repository, number, "/chat"), ["kind": guided ? "guided" : "ask"]), saved: false)
  }

  public static func comment(on repository: String, _ number: Int, _ body: String) -> Mutation<Void> {
    write(repository, number, "/comments", ["body": body])
  }

  public static func review(
    _ repository: String, _ number: Int, event: GithubReviewEvent, head: String, body: String,
    comments: [GithubReviewComment]
  ) -> Mutation<Void> {
    nonisolated struct Review: Encodable, Sendable {
      let event: String
      let head: String
      let body: String
      let comments: [GithubReviewComment]
    }

    return write(
      repository, number, "/reviews", Review(event: event.rawValue, head: head, body: body, comments: comments))
  }

  public static func change(_ repository: String, _ number: Int, _ action: GithubPullStatusAction) -> Mutation<Void> {
    Mutation { try await $0.send(pullPath(repository, number, "/\(action.rawValue)")) }
      .invalidating(pullKey(repository, number), pullsRoot, root.appending("ticket"))
  }

  public static func merge(
    _ repository: String, _ number: Int, method: GithubMergeMethod, head: String, bypass: Bool
  ) -> Mutation<GithubMergeOutcome> {
    nonisolated struct Merge: Encodable {
      let method: String
      let head: String
      let bypass: Bool?
    }

    nonisolated struct Merged: Decodable { let status: GithubMergeOutcome }

    let body = Merge(method: method.rawValue, head: head, bypass: bypass ? true : nil)

    return Mutation { try await $0.post(pullPath(repository, number, "/merge"), body, as: Merged.self).status }
      .invalidating(pullKey(repository, number), pullsRoot, root.appending("ticket"))
  }

  public static func resolve(_ repository: String, _ number: Int, thread: String, resolved: Bool) -> Mutation<Void> {
    write(repository, number, resolved ? "/threads/resolve" : "/threads/unresolve", ["thread": thread])
  }

  public static func reply(_ repository: String, _ number: Int, thread: String, body: String) -> Mutation<Void> {
    write(repository, number, "/threads/reply", ["thread": thread, "body": body])
  }

  public static func changeLabel(
    _ repository: String, _ number: Int, _ action: GithubLabelAction, name: String
  ) -> Mutation<Void> {
    write(repository, number, "/labels", ["action": action.rawValue, "name": name])
  }

  public static func changeReviewer(
    _ repository: String, _ number: Int, _ action: GithubReviewerAction, login: String, team: String?
  ) -> Mutation<Void> {
    nonisolated struct Change: Encodable, Sendable {
      let action: String
      let login: String
      let team: String?
    }

    return write(repository, number, "/reviewers", Change(action: action.rawValue, login: login, team: team))
  }

  public static func describe(_ repository: String, _ number: Int, body: String) -> Mutation<Void> {
    write(repository, number, "/description", ["body": body])
  }
}
