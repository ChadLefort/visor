import Foundation

/// A check's or run's state; anything a newer server adds reads as neutral.
public enum GithubCheckState: String, OpenEnum, Sendable, CaseIterable {
  case failed, running, none, neutral, passed

  public init(unknown: String) { self = .neutral }

  /// How a state reads as a check's and as a run's or job's, and where it sorts, as `CHECK_STATE`
  /// gives them.
  struct Words: Decodable, Sendable {
    let label: String
    let runLabel: String
    let order: Int
  }

  private var words: Words? { Contract.shared.checkStates[rawValue] }

  /// Failing first, then running, so a summary never hides a problem.
  public var order: Int { words?.order ?? 0 }

  public var label: String { words?.label ?? rawValue }

  /// How a run or job's state reads, as GitHub words it.
  public var runLabel: String { words?.runLabel ?? rawValue }
}

/// Open, closed or merged; anything else reads as open.
public enum PullState: String, OpenEnum, Sendable {
  case open, closed, merged

  public init(unknown: String) { self = .open }
}

/// The review decision; anything else reads as not reviewed.
public enum PullReview: String, OpenEnum, Sendable {
  case approved, changes, required, none

  public init(unknown: String) { self = .none }
}

public struct GithubLabel: Decodable, Sendable, Hashable {
  public let name: String
  /// GitHub's hex colour, without the #.
  public let color: String?
  public let description: String?
}

/// A pull request as the lists show it, from `/api/github/pulls`.
public struct GithubPull: Decodable, Sendable, Hashable, Identifiable {
  /// Where it sits in a stack, counted up from the base branch.
  public struct StackPlace: Decodable, Sendable, Hashable {
    public let number: Int
    public let position: Int
    public let size: Int
  }

  public let repository: String
  public let number: Int
  public let title: String
  public let url: String
  public let author: String
  public let draft: Bool
  public let state: PullState
  public let branch: String
  public let base: String
  public let additions: Int
  public let deletions: Int
  public let review: PullReview
  /// `mergeable`, `conflicting` or `unknown`.
  public let mergeable: String
  public let checks: GithubCheckState
  public let labels: [GithubLabel]
  public let updatedAt: String
  public let stack: StackPlace?

  public var id: String { "\(repository)#\(number)" }
  public var updated: Date { ISO8601.date(updatedAt) ?? .distantPast }
  public var conflicts: Bool { state == .open && mergeable == "conflicting" }

  /// Its stage in Visor's colours and what that says, as the server reads them.
  public let stage: String
  public let statusLabel: String
}

/// The owner's open pull requests and the ones waiting on their review.
public struct GithubPulls: Decodable, Sendable, Hashable {
  public let login: String
  public let authored: [GithubPull]
  public let reviewing: [GithubPull]

  /// Pull requests by repository, the most recently active first, each newest first.
  public static func byRepository(_ pulls: [GithubPull]) -> [(repository: String, pulls: [GithubPull])] {
    let sorted = pulls.sorted { $0.updated > $1.updated }
    var order: [String] = []
    var groups: [String: [GithubPull]] = [:]

    for pull in sorted {
      if groups[pull.repository] == nil { order.append(pull.repository) }

      groups[pull.repository, default: []].append(pull)
    }

    return order.map { ($0, groups[$0] ?? []) }
  }
}

/// A check on the head commit. Actions jobs carry their run and job, whose steps and log Visor reads.
public struct GithubCheck: Decodable, Sendable, Hashable, Identifiable {
  public let name: String
  public let workflow: String?
  public let state: GithubCheckState
  public let url: String?
  public let runId: Int?
  public let jobId: Int?

  public var id: String { "\(workflow ?? ""):\(name):\(jobId.map(String.init) ?? "")" }

  /// Checks by workflow, failures first in each and the workflow with the worst first.
  public static func byWorkflow(_ checks: [GithubCheck]) -> [(workflow: String, checks: [GithubCheck])] {
    var order: [String] = []
    var groups: [String: [GithubCheck]] = [:]

    for check in checks.sorted(by: { $0.state.order < $1.state.order }) {
      let workflow = check.workflow ?? "Other checks"

      if groups[workflow] == nil { order.append(workflow) }

      groups[workflow, default: []].append(check)
    }

    return order.map { ($0, groups[$0] ?? []) }
  }
}

public struct GithubComment: Decodable, Sendable, Hashable {
  public let author: String
  public let avatar: String?
  public let body: String
  public let createdAt: String
  /// What the review said, when the comment is a review's.
  public let review: ReviewerState?
  /// A workflow's report, which starts folded as the web shows it.
  public let collapsed: Bool?
}

/// An inline review thread on the diff.
public struct GithubThread: Decodable, Sendable, Hashable, Identifiable {
  public let id: String
  public let path: String
  public let side: String
  public let line: Int
  public let resolved: Bool
  public let outdated: Bool
  public let comments: [GithubComment]
}

/// Where someone's review stands: owed while `requested`, else what they said; anything a newer
/// server adds reads as a comment.
public enum ReviewerState: String, OpenEnum, Sendable, CaseIterable {
  case requested, approved, changes, commented

  public init(unknown: String) { self = .commented }
}

/// Someone asked to review, or who has.
public struct GithubReviewer: Decodable, Sendable, Hashable, Identifiable {
  public let login: String
  public let avatar: String?
  public let state: ReviewerState
  public let team: String?

  public var id: String { team.map { "team:\($0)" } ?? login }
}

/// The stack a pull request belongs to, its parts from the base branch up.
public struct GithubStack: Decodable, Sendable, Hashable {
  public struct Part: Decodable, Sendable, Hashable, Identifiable {
    public let number: Int
    public let title: String
    public let branch: String
    public let state: PullState
    public let draft: Bool
    public let position: Int

    public var id: Int { number }
  }

  public let number: Int
  public let base: String
  public let pulls: [Part]
}

/// A pull request on its own page, from `/api/github/pulls/:owner/:name/:number`.
public struct GithubPullDetail: Decodable, Sendable, Hashable {
  public let pull: GithubPull
  public let reviewers: [GithubReviewer]
  public let authorAvatar: String?
  /// Who gh is signed in as.
  public let viewer: String
  public let body: String
  public let checks: [GithubCheck]
  public let comments: [GithubComment]
  public let threads: [GithubThread]
  public let stack: GithubStack?
}

/// An Actions run, from `/api/github/runs`.
public struct GithubRun: Decodable, Sendable, Hashable, Identifiable {
  public let repository: String
  public let id: Int
  public let title: String
  public let workflow: String
  public let branch: String
  public let event: String
  public let state: GithubCheckState
  public let url: String
  public let createdAt: String

  public var created: Date { ISO8601.date(createdAt) ?? .distantPast }
}

public struct GithubJob: Decodable, Sendable, Hashable, Identifiable {
  public struct Step: Decodable, Sendable, Hashable {
    public let name: String
    public let state: GithubCheckState
  }

  public let id: Int
  public let name: String
  public let state: GithubCheckState
  public let url: String?
  public let steps: [Step]
}

/// A run with its jobs and their steps, from `/api/github/runs/:owner/:name/:id`.
public struct GithubRunDetail: Decodable, Sendable, Hashable {
  public let run: GithubRun
  public let jobs: [GithubJob]

  /// Whether a re-run of failed jobs has anything to do.
  public var failed: Bool { run.state == .failed || jobs.contains { $0.state == .failed } }
}

/// A job's log, from `/api/github/jobs/:owner/:name/:id/log`, whole and by step as the server splits
/// it; `truncated` when only its end fit.
public struct GithubJobLog: Decodable, Sendable, Hashable {
  public struct Section: Decodable, Sendable, Hashable {
    public let step: String
    public let lines: [String]
  }

  public let text: String
  public let truncated: Bool
  public let sections: [Section]
}

extension VisorClient {
  // A repository is `owner/name`, two parts of the route.
  private static func repositoryPath(_ base: String, _ repository: String, _ rest: String) -> String {
    "/api/github/\(base)/" + repository.split(separator: "/").map { escape(String($0)) }.joined(separator: "/") + rest
  }

  public func githubPulls() async throws -> GithubPulls { try await get("/api/github/pulls") }

  public func githubRuns() async throws -> [GithubRun] { try await get("/api/github/runs") }

  public func pull(_ repository: String, _ number: Int) async throws -> GithubPullDetail {
    try await get(Self.repositoryPath("pulls", repository, "/\(number)"))
  }

  /// A pull request's diff, file by file.
  public func pullDiff(_ repository: String, _ number: Int) async throws -> [PatchFile] {
    nonisolated struct Diff: Decodable { let patch: String }

    return PatchFile.parse(
      try await get(Self.repositoryPath("pulls", repository, "/\(number)/diff"), as: Diff.self).patch)
  }

  public func run(_ repository: String, _ id: Int) async throws -> GithubRunDetail {
    try await get(Self.repositoryPath("runs", repository, "/\(id)"))
  }

  public func jobLog(_ repository: String, _ job: Int) async throws -> GithubJobLog {
    try await get(Self.repositoryPath("jobs", repository, "/\(job)/log"))
  }

  /// Starts a run again: only its failed jobs, or all of them.
  public func rerun(_ repository: String, run id: Int, failedOnly: Bool) async throws {
    try await send(Self.repositoryPath("runs", repository, "/\(id)/rerun"), ["mode": failedOnly ? "failed" : "all"])
  }

  public func rerun(_ repository: String, job: Int) async throws {
    try await send(Self.repositoryPath("jobs", repository, "/\(job)/rerun"))
  }
}
