import Foundation

public enum GithubCheckState: String, OpenEnum, Sendable, CaseIterable {
  case failed, running, none, neutral, passed

  public init(unknown: String) { self = .neutral }

  struct Words: Decodable, Sendable {
    let label: String
    let runLabel: String
    let order: Int
  }

  private var words: Words? { Contract.shared.checkStates[rawValue] }

  /// Failing first, then running, so a summary never hides a problem.
  public var order: Int { words?.order ?? 0 }

  public var label: String { words?.label ?? rawValue }

  public var runLabel: String { words?.runLabel ?? rawValue }
}

public enum PullState: String, OpenEnum, Sendable, CaseIterable {
  case open, closed, merged

  public init(unknown: String) { self = .open }
}

public enum PullReview: String, OpenEnum, Sendable, CaseIterable {
  case approved, changes, required, none

  public init(unknown: String) { self = .none }

  public struct Badge: Decodable, Sendable {
    public let label: String
    public let stage: String
  }

  public var badge: Badge? { Contract.shared.pullReviews[rawValue] }
}

public struct GithubLabel: Decodable, Sendable, Hashable {
  public let name: String
  /// GitHub's hex colour, without the #.
  public let color: String?
  public let description: String?
}

public struct GithubPull: Decodable, Sendable, Hashable, Identifiable {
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
  public let editable: Bool?
  public let stack: StackPlace?
  /// A conversation points at it, which only the lists' answer says.
  public let linked: Bool?

  public var id: String { "\(repository)#\(number)" }
  public var updated: Date { ISO8601.date(updatedAt) ?? .distantPast }
  public var conflicts: Bool { state == .open && mergeable == "conflicting" }

  public let stage: String
  public let statusLabel: String
  public let standing: String?
  public let reviewStanding: String?

  public var needsAttention: Bool { standing == "attention" }
}

public struct GithubPulls: Decodable, Sendable, Hashable {
  public let login: String
  public let authored: [GithubPull]
  public let reviewing: [GithubPull]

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

public enum PullEntry: Sendable, Hashable, Identifiable {
  case pull(GithubPull)
  case stack(PullStackGroup)

  public var id: String {
    switch self {
    case .pull(let pull): pull.id
    case .stack(let stack): stack.id
    }
  }
}

public struct PullStackGroup: Sendable, Hashable {
  public let id: String
  public let number: Int
  public let size: Int
  public let pulls: [GithubPull]
  public let checks: GithubCheckState
  public let attention: Bool
}

extension GithubPulls {
  public static func entries(_ pulls: [GithubPull]) -> [PullEntry] {
    let stackId = { (pull: GithubPull) in pull.stack.map { "\(pull.repository)#\($0.number)" } }
    let members = Dictionary(grouping: pulls.filter { stackId($0) != nil }) { stackId($0) ?? "" }
    var placed = Set<String>()

    return pulls.compactMap { pull in
      guard let id = stackId(pull), let stack = pull.stack, let parts = members[id], parts.count > 1 else {
        return .pull(pull)
      }

      guard placed.insert(id).inserted else { return nil }

      return .stack(
        PullStackGroup(
          id: id, number: stack.number, size: stack.size,
          pulls: parts.sorted { ($0.stack?.position ?? 0) > ($1.stack?.position ?? 0) },
          checks: .together(parts.map(\.checks)), attention: parts.contains(where: \.needsAttention)))
    }
  }
}

extension GithubCheckState {
  public static func together(_ states: [GithubCheckState]) -> GithubCheckState {
    let seen = states.filter { $0 != .none }.min { $0.order < $1.order } ?? .none

    if seen == .failed || seen == .running { return seen }

    return states.contains(.none) ? .none : seen
  }
}

extension Int {
  /// A pull request's or issue's number as GitHub writes it, "#1387"; SwiftUI's `Text` would group
  /// its digits like a count's.
  public var issueReference: String { "#\(self)" }
}

public struct GithubCheck: Decodable, Sendable, Hashable, Identifiable {
  public let name: String
  public let workflow: String?
  public let state: GithubCheckState
  public let url: String?
  public let runId: Int?
  public let jobId: Int?

  public var id: String { "\(workflow ?? ""):\(name):\(jobId.map(String.init) ?? "")" }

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
  public let review: ReviewerState?
  public let collapsed: Bool?
}

public struct GithubThread: Decodable, Sendable, Hashable, Identifiable {
  public let id: String
  public let path: String
  public let side: String
  public let line: Int
  public let resolved: Bool
  public let outdated: Bool
  public let resolvable: Bool?
  public let unresolvable: Bool?
  public let replyable: Bool?
  public let comments: [GithubComment]

  public func sits(on line: PatchFile.Line, in file: String) -> Bool {
    !outdated && path == file && self.line == (side == "old" ? line.old : line.new)
  }
}

public enum ReviewerState: String, OpenEnum, Sendable, CaseIterable {
  case requested, approved, changes, commented

  public init(unknown: String) { self = .commented }
}

public struct GithubReviewer: Decodable, Sendable, Hashable, Identifiable {
  public let login: String
  public let avatar: String?
  public let state: ReviewerState
  public let team: String?

  public var id: String { team.map { "team:\($0)" } ?? login }
}

public struct GithubStack: Decodable, Sendable, Hashable {
  public struct Part: Decodable, Sendable, Hashable, Identifiable {
    public let number: Int
    public let title: String
    public let branch: String
    public let state: PullState
    public let draft: Bool
    public let position: Int
    public let status: GithubMergeStatus?
    public let stage: String
    public let statusLabel: String

    public var id: Int { number }
  }

  public let number: Int
  public let base: String
  public let pulls: [Part]
}

public struct GithubPullDetail: Decodable, Sendable, Hashable {
  public let pull: GithubPull
  public let merge: GithubMerge?
  public let reviewers: [GithubReviewer]
  public let authorAvatar: String?
  public let viewer: String
  public let body: String
  // oxlint-disable-next-line visor/comments
  /// Changing labels takes triage access to the repository.
  public let labelable: Bool?
  public let checks: [GithubCheck]
  public let comments: [GithubComment]
  public let threads: [GithubThread]
  public let stack: GithubStack?
}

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

public struct GithubRunDetail: Decodable, Sendable, Hashable {
  public let run: GithubRun
  public let jobs: [GithubJob]

  public var failed: Bool { run.state == .failed || jobs.contains { $0.state == .failed } }
}

public struct GithubJobLog: Decodable, Sendable, Hashable {
  public struct Section: Decodable, Sendable, Hashable {
    public let step: String
    public let lines: [String]
  }

  public let text: String
  public let truncated: Bool
  public let sections: [Section]

  // oxlint-disable-next-line visor/comments -- gh run view --log prefixes each line with a timestamp
  /// gh stamps a time on each log line.
  public static func shown(_ lines: [String]) -> String {
    lines.map { $0.replacing(#/^\d{4}-\d{2}-\d{2}T[\d:.]+Z ?/#, with: "") }.joined(separator: "\n")
  }

  public struct Line: Sendable, Hashable {
    public let time: String?
    public let text: String
    public let error: Bool
  }

  // oxlint-disable-next-line visor/comments -- GitHub Actions endgroup lines carry no text
  /// The runner's group ends carry nothing.
  public static func lines(_ lines: [String]) -> [Line] {
    lines.compactMap { line in
      let stamp = line.firstMatch(of: #/^\x{FEFF}?\d{4}-\d\d-\d\dT(\d\d:\d\d:\d\d)[\d:.]*Z ?/#)
      let rest = stamp.map { line[$0.range.upperBound...] } ?? line[...]
      let marker = rest.firstMatch(of: #/^##\[(group|error|endgroup)\]/#)

      if marker?.output.1 == "endgroup" { return nil }

      return Line(
        time: stamp.map { String($0.output.1) },
        text: String(marker.map { rest[$0.range.upperBound...] } ?? rest),
        error: marker?.output.1 == "error")
    }
  }
}

extension VisorClient {
  static func repositoryPath(_ base: String, _ repository: String, _ rest: String) -> String {
    "/api/github/\(base)/" + repository.split(separator: "/").map { escape(String($0)) }.joined(separator: "/") + rest
  }

  public func githubPulls(_ state: PullState = .open) async throws -> GithubPulls {
    try await get(Self.path("/api/github/pulls", ["state": state.rawValue]))
  }

  public func everyGithubPull(_ state: PullState = .open) async throws -> [GithubPull] {
    try await get(Self.path("/api/github/pulls/all", ["state": state.rawValue]))
  }

  public func githubRuns() async throws -> [GithubRun] { try await get("/api/github/runs") }

  public func ticketPulls(_ key: String) async throws -> [GithubPull] {
    try await get("/api/github/tickets/\(Self.escape(key))/pulls")
  }

  public func pull(_ repository: String, _ number: Int) async throws -> GithubPullDetail {
    try await get(Self.repositoryPath("pulls", repository, "/\(number)"))
  }

  public func viewedFiles(_ repository: String, _ number: Int) async throws -> Set<String> {
    nonisolated struct Viewed: Decodable { let paths: [String] }

    return Set(try await get(Self.repositoryPath("pulls", repository, "/\(number)/viewed"), as: Viewed.self).paths)
  }

  public func markViewed(_ repository: String, _ number: Int, path: String, viewed: Bool) async throws {
    nonisolated struct Mark: Encodable {
      let path: String
      let viewed: Bool
    }

    try await send(Self.repositoryPath("pulls", repository, "/\(number)/viewed"), Mark(path: path, viewed: viewed))
  }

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

  public func rerun(_ repository: String, run id: Int, failedOnly: Bool) async throws {
    try await send(Self.repositoryPath("runs", repository, "/\(id)/rerun"), ["mode": failedOnly ? "failed" : "all"])
  }

  public func rerun(_ repository: String, job: Int) async throws {
    try await send(Self.repositoryPath("jobs", repository, "/\(job)/rerun"))
  }
}
