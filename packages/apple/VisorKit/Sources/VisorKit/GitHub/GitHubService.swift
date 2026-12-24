import Foundation

public struct GithubOverview: Decodable, Sendable, Hashable {
  public let open: GithubPulls
  public let every: [GithubPull]
  public let merged: GithubPulls
}

public enum GitHubService {
  public static let root = QueryKey("github")
  public static let pullsRoot = root.appending("pulls")

  public static let overview = Query<GithubOverview>.get(
    pullsRoot.appending("overview"), "/api/github/overview", fresh: Contract.shared.queryTiming.githubPulls.fresh,
    every: Contract.shared.queryTiming.githubPulls.every)

  public static func pulls(_ state: PullState) -> Query<GithubPulls> {
    .get(
      pullsRoot.appending("mine", state.rawValue), VisorClient.path("/api/github/pulls", ["state": state.rawValue]),
      fresh: timing(state).fresh, every: timing(state).every)
  }

  public static func everyPull(_ state: PullState) -> Query<[GithubPull]> {
    .get(
      pullsRoot.appending("every", state.rawValue),
      VisorClient.path("/api/github/pulls/all", ["state": state.rawValue]),
      fresh: timing(state).fresh, every: timing(state).every)
  }

  private static func timing(_ state: PullState) -> QueryTiming {
    state == .open ? Contract.shared.queryTiming.githubPulls : Contract.shared.queryTiming.githubClosedPulls
  }

  public static let runs = Query<[GithubRun]>.get(
    root.appending("runs"), "/api/github/runs", fresh: Contract.shared.queryTiming.ciRuns.fresh)

  public static func ticketPulls(_ key: String) -> Query<[GithubPull]> {
    .get(
      root.appending("ticket", key), "/api/github/tickets/\(VisorClient.escape(key))/pulls",
      fresh: Contract.shared.queryTiming.githubTicketPulls.fresh,
      every: Contract.shared.queryTiming.githubTicketPulls.every)
  }

  public static func pull(_ repository: String, _ number: Int) -> Query<GithubPullDetail> {
    .get(
      root.appending("pull", repository, String(number)),
      VisorClient.repositoryPath("pulls", repository, "/\(number)"),
      fresh: Contract.shared.queryTiming.githubPulls.fresh,
      every: Contract.shared.queryTiming.githubPulls.every)
  }

  static func pullAnew(_ repository: String, _ number: Int) -> Query<GithubPullDetail> {
    let kept = pull(repository, number)

    return .get(
      kept.key, VisorClient.path(VisorClient.repositoryPath("pulls", repository, "/\(number)"), ["fresh": "1"]))
  }

  public static func viewedFiles(_ repository: String, _ number: Int) -> Query<Set<String>> {
    nonisolated struct Viewed: Decodable { let paths: [String] }

    return .get(
      root.appending("pull", repository, String(number), "viewed"),
      VisorClient.repositoryPath("pulls", repository, "/\(number)/viewed"), as: Viewed.self, saved: false
    ) { Set($0.paths) }
  }

  public static func diff(_ repository: String, _ number: Int) -> Query<[PatchFile]> {
    nonisolated struct Diff: Decodable { let patch: String }

    return .get(
      root.appending("pull", repository, String(number), "diff"),
      VisorClient.repositoryPath("pulls", repository, "/\(number)/diff"), as: Diff.self,
      fresh: Contract.shared.queryTiming.githubPulls.fresh, saved: false
    ) { PatchFile.parse($0.patch) }
  }

  public static func run(_ repository: String, _ id: Int) -> Query<GithubRunDetail> {
    .get(root.appending("run", repository, String(id)), VisorClient.repositoryPath("runs", repository, "/\(id)"))
  }

  public static func jobLog(_ repository: String, _ job: Int) -> Query<GithubJobLog> {
    .get(
      root.appending("job", repository, String(job), "log"),
      VisorClient.repositoryPath("jobs", repository, "/\(job)/log"),
      saved: false)
  }

  public static func markViewed(_ repository: String, _ number: Int, path: String, viewed: Bool) -> Mutation<Void> {
    nonisolated struct Mark: Encodable {
      let path: String
      let viewed: Bool
    }

    let files = viewedFiles(repository, number)

    return Mutation {
      try await $0.send(
        VisorClient.repositoryPath("pulls", repository, "/\(number)/viewed"), Mark(path: path, viewed: viewed))
    }
    .editing { store in
      store.update(files) { paths in
        if viewed { paths.insert(path) } else { paths.remove(path) }
      }
    }
  }

  public static func rerun(_ repository: String, run id: Int, failedOnly: Bool) -> Mutation<Void> {
    Mutation {
      try await $0.send(
        VisorClient.repositoryPath("runs", repository, "/\(id)/rerun"), ["mode": failedOnly ? "failed" : "all"])
    }
    .invalidating(root.appending("run", repository, String(id)), root.appending("runs"))
  }

  public static func rerun(_ repository: String, job: Int, of run: Int) -> Mutation<Void> {
    Mutation { try await $0.send(VisorClient.repositoryPath("jobs", repository, "/\(job)/rerun")) }
      .invalidating(root.appending("run", repository, String(run)), root.appending("runs"))
  }
}

extension QueryStore {
  /// Reads the pull request from GitHub past what the server kept. The server lets go of the diff then too, so that
  /// and the viewed marks count as old only once the answer is here.
  public func refreshPull(_ repository: String, _ number: Int) async throws -> GithubPullDetail {
    guard let client else { throw VisorError(status: 401, message: "Sign in to Visor first.") }

    let detail = try await GitHubService.pullAnew(repository, number).run(on: client)

    set(GitHubService.pull(repository, number), detail)
    invalidate(GitHubService.diff(repository, number).key)
    invalidate(GitHubService.viewedFiles(repository, number).key)

    return detail
  }
}
