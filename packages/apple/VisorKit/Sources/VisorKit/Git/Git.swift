import Foundation

public enum GitTarget: Sendable, Hashable {
  case conversation(String)
  case directory(String)

  var query: (key: String, value: String) {
    switch self {
    case .conversation(let key): ("key", key)
    case .directory(let path): ("folder", path)
    }
  }
}

public struct GitFileChange: Decodable, Sendable, Hashable, ChangedFile {
  public let path: String
  public let oldPath: String?
  /// added, modified, deleted, renamed, copied, typechange, untracked or conflicted.
  public let change: String
  public let added: Int?
  public let removed: Int?

  public var id: String { path }
  public var from: String? { oldPath }
  public var counts: (added: Int, removed: Int)? { added.flatMap { added in removed.map { (added, $0) } } }
}

public struct GitDistance: Decodable, Sendable, Hashable {
  public let name: String
  public let ahead: Int
  public let behind: Int
}

public struct GitOperation: Decodable, Sendable, Hashable {
  /// rebase, merge, cherry-pick or revert.
  public let kind: String
  public let onto: String?
  public let conflicts: [String]
  public let step: Int?
  public let total: Int?
}

public struct GitStatus: Decodable, Sendable, Hashable {
  public let branch: String?
  public let head: String?
  public let defaultBranch: String?
  public let upstream: GitDistance?
  public let main: GitDistance?
  public let remotes: [String]
  public let operation: GitOperation?
  public let staged: [GitFileChange]
  public let unstaged: [GitFileChange]
  public let agents: [String]
}

public struct GitPerson: Decodable, Sendable, Hashable, Identifiable {
  public let name: String
  public let email: String
  public let avatar: String?
  public let tone: String

  public var id: String { email }
}

public struct GitPill: Decodable, Sendable, Hashable {
  public enum Kind: OpenEnum, Sendable, Hashable {
    case head, branch, remote, tag
    case unknown(String)

    public init?(rawValue: String) {
      switch rawValue {
      case "head": self = .head
      case "branch": self = .branch
      case "remote": self = .remote
      case "tag": self = .tag
      default: return nil
      }
    }

    public init(unknown: String) { self = .unknown(unknown) }

    public var rawValue: String {
      switch self {
      case .head: "head"
      case .branch: "branch"
      case .remote: "remote"
      case .tag: "tag"
      case .unknown(let raw): raw
      }
    }
  }

  public let kind: Kind
  public let name: String
  public let current: Bool?
}

public struct GitSegment: Decodable, Sendable, Hashable {
  public enum Half: String, OpenEnum, Sendable, CaseIterable {
    case top, bottom, unknown

    public init(unknown: String) { self = .unknown }
  }

  public let from: Int
  public let to: Int
  public let half: Half
  public let color: String
}

public struct GitGraphRow: Decodable, Sendable, Hashable, Identifiable {
  public let id: String
  public let short: String
  public let parents: [String]
  public let subject: String
  public let author: GitPerson
  public let date: String
  public let pills: [GitPill]
  public let lane: Int
  public let color: String
  public let segments: [GitSegment]
  public let hidden: Int
  public let dim: Bool
}

public struct GitGraphSearch: Decodable, Sendable, Hashable {
  public struct Match: Decodable, Sendable, Hashable {
    public let id: String
    public let row: Int
  }

  public let total: Int
  public let matches: [Match]
}

public struct GitGraphPage: Decodable, Sendable, Hashable {
  public let rows: [GitGraphRow]
  public let search: GitGraphSearch?
  public let lanes: Int
  public let overflow: Int?
  public let hidden: Int
  public let cursor: String?
}

public struct GitRef: Decodable, Sendable, Hashable, Identifiable {
  public let kind: String
  public let name: String
  public let current: Bool?
  public let worktree: String?

  public var id: String { "\(kind):\(name)" }
}

public struct GitRefsPage: Decodable, Sendable, Hashable {
  public let refs: [GitRef]
  public let cursor: String?
}

public struct GitAuthorsPage: Decodable, Sendable, Hashable {
  public let authors: [GitPerson]
  public let cursor: String?
}

public struct GitHistoryFilters: Sendable, Hashable {
  public var query = ""
  public var authors: [String] = []
  public var focus: [String] = []
  public var hideOthers = false

  public init() {}

  public var isNarrowed: Bool { !authors.isEmpty || !focus.isEmpty }

  var pairs: [(String, String)] {
    let query = query.trimmingCharacters(in: .whitespaces)

    return (query.isEmpty ? [] : [("query", query)]) + authors.map { ("author", $0) } + focus.map { ("focus", $0) }
      + [("others", hideOthers ? "hide" : "dim")]
  }
}

public struct GitAction: Codable, Sendable, Hashable {
  public enum Kind: OpenEnum, Sendable, Hashable {
    case stage, unstage, discard, commit, pull, push, rebase, merge, fastForward, cherryPick, rewrite
    case branchCreate, checkout, revert, reset, branchDelete, `continue`, abort
    case unknown(String)

    public init?(rawValue: String) {
      switch rawValue {
      case "stage": self = .stage
      case "unstage": self = .unstage
      case "discard": self = .discard
      case "commit": self = .commit
      case "pull": self = .pull
      case "push": self = .push
      case "rebase": self = .rebase
      case "merge": self = .merge
      case "fast-forward": self = .fastForward
      case "cherry-pick": self = .cherryPick
      case "rewrite": self = .rewrite
      case "branch-create": self = .branchCreate
      case "checkout": self = .checkout
      case "revert": self = .revert
      case "reset": self = .reset
      case "branch-delete": self = .branchDelete
      case "continue": self = .continue
      case "abort": self = .abort
      default: return nil
      }
    }

    public init(unknown: String) { self = .unknown(unknown) }

    public var rawValue: String {
      switch self {
      case .stage: "stage"
      case .unstage: "unstage"
      case .discard: "discard"
      case .commit: "commit"
      case .pull: "pull"
      case .push: "push"
      case .rebase: "rebase"
      case .merge: "merge"
      case .fastForward: "fast-forward"
      case .cherryPick: "cherry-pick"
      case .rewrite: "rewrite"
      case .branchCreate: "branch-create"
      case .checkout: "checkout"
      case .revert: "revert"
      case .reset: "reset"
      case .branchDelete: "branch-delete"
      case .continue: "continue"
      case .abort: "abort"
      case .unknown(let raw): raw
      }
    }
  }

  public let json: JSONValue

  public init(from decoder: any Decoder) throws { json = try JSONValue(from: decoder) }

  public func encode(to encoder: any Encoder) throws { try json.encode(to: encoder) }

  private init(_ kind: Kind, _ fields: [String: JSONValue] = [:]) {
    json = .object(fields.merging(["kind": .string(kind.rawValue)]) { _, kind in kind })
  }

  public var kind: Kind {
    let raw = json["kind"]?.string ?? ""

    return Kind(rawValue: raw) ?? .unknown(raw)
  }

  public var verb: String { Contract.shared.git.verbs[kind.rawValue] ?? kind.rawValue.capitalized }

  public static func stage(_ paths: [String]) -> Self { Self(.stage, selection(paths)) }
  public static func unstage(_ paths: [String]) -> Self { Self(.unstage, selection(paths)) }
  public static func discard(_ paths: [String]) -> Self { Self(.discard, selection(paths)) }
  public static func stage(path: String, hunk: String) -> Self { Self(.stage, hunkSelection(path, hunk)) }
  public static func unstage(path: String, hunk: String) -> Self { Self(.unstage, hunkSelection(path, hunk)) }
  public static func discard(path: String, hunk: String) -> Self { Self(.discard, hunkSelection(path, hunk)) }
  public static func commit(_ message: String) -> Self { Self(.commit, ["message": .string(message)]) }
  public static let pull = Self(.pull)
  public static func push(_ branch: String, to remote: String, force: Bool = false) -> Self {
    Self(.push, ["branch": .string(branch), "remote": .string(remote), "force": .bool(force)])
  }
  public static func rebase(onto: String) -> Self { Self(.rebase, ["onto": .string(onto)]) }
  public static func createBranch(_ name: String, at: String) -> Self {
    Self(.branchCreate, ["name": .string(name), "at": .string(at)])
  }
  public static func deleteBranch(_ name: String) -> Self { Self(.branchDelete, ["name": .string(name)]) }
  public static let `continue` = Self(.continue)
  public static let abort = Self(.abort)

  private static func selection(_ paths: [String]) -> [String: JSONValue] {
    ["selection": .object(["paths": .array(paths.map(JSONValue.string))])]
  }

  private static func hunkSelection(_ path: String, _ hunk: String) -> [String: JSONValue] {
    ["selection": .object(["path": .string(path), "hunk": .string(hunk)])]
  }
}

public struct GitHunk: Decodable, Sendable, Hashable, Identifiable {
  public let id: String
  public let header: String
  public let oldStart: Int
  public let oldLines: Int
  public let newStart: Int
  public let newLines: Int
  public let text: String
}

public struct GitFileDiff: Decodable, Sendable, Hashable {
  public let path: String
  public let patch: String
  public let head: String
  public let hunks: [GitHunk]
  public let binary: Bool

  public func hunkAsPatch(_ hunk: GitHunk) -> String { "\(head)\n\(hunk.text)\n" }
}

public struct GitCommit: Decodable, Sendable, Hashable, Identifiable {
  public let id: String
  public let short: String
  public let parents: [String]
  public let subject: String
  public let body: String
  public let author: GitPerson
  public let date: String
  public let pills: [GitPill]
  public let files: [GitFileChange]
}

public struct GitPreview: Decodable, Sendable, Hashable {
  public let summary: String
  public let refused: String?
  public let lost: [String]
  public let details: [String]?
  public let conflicts: [String]?
  public let undoable: Bool
  public let confirm: String?
  public let alternatives: [Alternative]

  public struct Alternative: Decodable, Sendable, Hashable {
    public let label: String
    public let action: GitAction
  }
}

public struct GitActionRequest: Encodable, Sendable {
  public let action: GitAction
  public let confirm: String?
  public let override: Bool

  public init(action: GitAction, confirm: String? = nil, override: Bool = false) {
    self.action = action
    self.confirm = confirm
    self.override = override
  }
}

public enum GitActionResult: Decodable, Sendable, Hashable {
  public enum Refusal: OpenEnum, Sendable, Hashable {
    case agentRunning, confirm, changed, notAllowed
    case unknown(String)

    public init?(rawValue: String) {
      switch rawValue {
      case "agent-running": self = .agentRunning
      case "confirm": self = .confirm
      case "changed": self = .changed
      case "not-allowed": self = .notAllowed
      default: return nil
      }
    }

    public init(unknown: String) { self = .unknown(unknown) }

    public var rawValue: String {
      switch self {
      case .agentRunning: "agent-running"
      case .confirm: "confirm"
      case .changed: "changed"
      case .notAllowed: "not-allowed"
      case .unknown(let raw): raw
      }
    }
  }

  case done(message: String, undo: String?)
  case refused(reason: Refusal, message: String)
  case stopped(message: String, operation: GitOperation)
  case failed(message: String, output: String)

  private enum Keys: String, CodingKey { case outcome, message, undo, reason, operation, output }

  public init(from decoder: any Decoder) throws {
    let container = try decoder.container(keyedBy: Keys.self)
    let message = try container.decode(String.self, forKey: .message)

    switch try container.decode(String.self, forKey: .outcome) {
    case "done": self = .done(message: message, undo: try container.decodeIfPresent(String.self, forKey: .undo))
    case "refused": self = .refused(reason: try container.decode(Refusal.self, forKey: .reason), message: message)
    case "stopped":
      self = .stopped(message: message, operation: try container.decode(GitOperation.self, forKey: .operation))
    default:
      self = .failed(message: message, output: try container.decodeIfPresent(String.self, forKey: .output) ?? "")
    }
  }

  public var message: String {
    switch self {
    case .done(let message, _), .refused(_, let message), .stopped(let message, _), .failed(let message, _): message
    }
  }
}

public struct GitAsked: Decodable, Sendable, Hashable {
  public let key: String
}

public struct GitCommitRef: Hashable, Sendable {
  public let id: String
  public let short: String
  public let subject: String

  public init(id: String, short: String, subject: String) {
    self.id = id
    self.short = short
    self.subject = subject
  }
}

extension GitGraphRow {
  public var ref: GitCommitRef { GitCommitRef(id: id, short: short, subject: subject) }
}

public struct GitResolvedCommit: Decodable, Sendable, Hashable {
  public let state: String
  public let id: String?
  public let short: String?
  public let subject: String?

  public var commit: GitCommitRef? {
    guard state == "found", let id, let short, let subject else { return nil }

    return GitCommitRef(id: id, short: short, subject: subject)
  }
}

public struct GitResolved: Decodable, Sendable {
  public let commits: [String: GitResolvedCommit]
}

public enum CommitMentions {
  public static var resolveLimit: Int { Contract.shared.git.commitResolveLimit }

  private static let pattern = try? NSRegularExpression(pattern: Contract.shared.git.commitInText)

  public static func candidates(_ text: String) -> [String] {
    let found = pattern?.matches(in: text, range: NSRange(text.startIndex..., in: text)) ?? []
    var seen = Set<String>()

    return found.compactMap { Range($0.range, in: text).map { String(text[$0]) } }.filter { seen.insert($0).inserted }
  }
}

struct GitContract: Decodable, Sendable {
  struct Routes: Decodable, Sendable {
    let status, file, graph, refs, authors, commit, commitFile, preview, action, undo, ask, commitMessage,
      resolve: Route
  }

  struct Route: Decodable, Sendable {
    let method: String
    let path: String
  }

  struct ScopeLabel: Decodable, Sendable {
    let full: String
    let short: String
  }

  struct DiffScopes: Decodable, Sendable {
    let defaultScope: String
    let named: [String]
    let labels: [String: ScopeLabel]
  }

  struct ViewedFilesRules: Decodable, Sendable {
    let storageKey: String
    let maxViewed: Int
    let testFilePattern: String
  }

  let routes: Routes
  let writeLimitMs: Double
  let refusals: [String]
  let verbs: [String: String]
  let pills: [String]
  let commitInText: String
  let commitResolveLimit: Int
  let diffScopes: DiffScopes
  let viewedFiles: ViewedFilesRules
}

extension VisorClient {
  /// The phone draws at most this many lanes, the overflow lane included, and the server folds the rest.
  public static let gitLanes = 3

  func git<T: Decodable>(
    _ route: KeyPath<GitContract.Routes, GitContract.Route>, _ target: GitTarget, _ query: [(String, String)] = [],
    body: (some Encodable)? = String?.none
  ) async throws -> T {
    let rules = Contract.shared.git
    let method = rules.routes[keyPath: route].method
    let timeout = method == "GET" ? nil : Self.outlasting(rules.writeLimitMs)
    let (data, _) = try await data(
      for: request(
        Self.gitPath(route, target, query), method: method,
        body: try body.map { try Self.encoder.encode($0) }, timeout: timeout),
      longRunning: timeout != nil)

    return try Self.decoder.decode(T.self, from: data)
  }

  static func gitPath(
    _ route: KeyPath<GitContract.Routes, GitContract.Route>, _ target: GitTarget, _ query: [(String, String)] = []
  ) -> String {
    path(Contract.shared.git.routes[keyPath: route].path, [target.query] + query.map { (key: $0.0, value: $0.1) })
  }

  public func gitStatus(_ target: GitTarget) async throws -> GitStatus { try await git(\.status, target) }

  public func gitFileDiff(_ target: GitTarget, path: String, side: String) async throws -> GitFileDiff {
    try await git(\.file, target, [("path", path), ("side", side)])
  }

  public func gitCommit(_ target: GitTarget, id: String) async throws -> GitCommit {
    try await git(\.commit, target, [("id", id)])
  }

  public func gitCommitFile(_ target: GitTarget, id: String, path: String) async throws -> GitFileDiff {
    try await git(\.commitFile, target, [("id", id), ("path", path)])
  }

  public func gitAuthors(_ target: GitTarget, query: String = "", cursor: String? = nil) async throws -> GitAuthorsPage
  {
    try await git(\.authors, target, [("query", query)] + (cursor.map { [("cursor", $0)] } ?? []))
  }

  public func gitBranches(_ target: GitTarget, cursor: String? = nil) async throws -> GitRefsPage {
    try await git(\.refs, target, [("kind", "branch")] + (cursor.map { [("cursor", $0)] } ?? []))
  }

  public func gitPreview(_ target: GitTarget, _ action: GitAction) async throws -> GitPreview {
    try await git(\.preview, target, body: action)
  }

  public func gitRun(_ target: GitTarget, _ request: GitActionRequest) async throws -> GitActionResult {
    try await git(\.action, target, body: request)
  }

  public func gitUndo(_ target: GitTarget, entry: String, override: Bool = false) async throws -> GitActionResult {
    nonisolated struct Body: Encodable {
      let id: String
      let override: Bool
    }

    return try await git(\.undo, target, body: Body(id: entry, override: override))
  }

  public func gitAsk(_ target: GitTarget, _ intent: GitAskIntent, commit: String? = nil) async throws -> GitAsked {
    try await git(\.ask, target, body: GitAskBody(intent: intent, commit: commit))
  }

  public func gitCommitMessage(
    _ target: GitTarget, model: ModelReference? = nil
  ) async throws -> GitCommitMessage {
    try await git(\.commitMessage, target, body: GitCommitMessageRequest(model: model))
  }

  public func gitResolve(_ target: GitTarget, _ hashes: [String]) async throws -> GitResolved {
    nonisolated struct Body: Encodable { let hashes: [String] }

    return try await git(\.resolve, target, body: Body(hashes: hashes))
  }
}

public enum GitAskIntent: String, Encodable, Sendable {
  case commit, resolve, explain
}

public struct GitAskBody: Encodable, Sendable, Equatable {
  public let intent: GitAskIntent
  public let commit: String?
}

public struct GitCommitMessageRequest: Encodable, Equatable, Sendable {
  public let provider: String?
  public let modelId: String?

  public init(model: ModelReference?) {
    provider = model?.provider
    modelId = model?.modelId
  }
}

public struct GitCommitMessage: Decodable, Equatable, Sendable {
  public let message: String
  public let truncated: Bool

  public init(message: String, truncated: Bool) {
    self.message = message
    self.truncated = truncated
  }
}
