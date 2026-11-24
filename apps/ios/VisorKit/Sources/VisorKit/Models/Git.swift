import Foundation

/// Which checkout a Git request means: a conversation's, by its key, or a Code folder's, by its path.
public enum GitTarget: Sendable, Hashable {
  case conversation(String)
  case folder(String)

  var query: (key: String, value: String) {
    switch self {
    case .conversation(let key): ("key", key)
    case .folder(let path): ("folder", path)
    }
  }
}

/// One file's change, from the Git panel's answers (`packages/shared/src/git.ts`). Line counts are
/// missing for binary and untracked files.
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

/// How far a branch is from another: commits only it has, and commits only the other has.
public struct GitDistance: Decodable, Sendable, Hashable {
  public let name: String
  public let ahead: Int
  public let behind: Int
}

/// A rebase, merge or cherry-pick that stopped, waiting on conflicts or Continue.
public struct GitOperation: Decodable, Sendable, Hashable {
  /// rebase, merge, cherry-pick or revert.
  public let kind: String
  public let onto: String?
  public let conflicts: [String]
  public let step: Int?
  public let total: Int?
}

public struct GitStatus: Decodable, Sendable, Hashable {
  /// Nil when HEAD is detached.
  public let branch: String?
  public let head: String?
  public let defaultBranch: String?
  public let upstream: GitDistance?
  /// Against the default branch; nil on it.
  public let main: GitDistance?
  /// The remotes a branch can be pushed to.
  public let remotes: [String]
  public let operation: GitOperation?
  public let staged: [GitFileChange]
  public let unstaged: [GitFileChange]
  /// Conversations whose agent is working in this checkout now.
  public let agents: [String]
}

/// A commit's author as the server draws them: the path of their picture on this Visor, once it has
/// found one, and the theme colour of their monogram until it loads or without one.
public struct GitPerson: Decodable, Sendable, Hashable, Identifiable {
  public let name: String
  public let email: String
  public let avatar: String?
  public let tone: String

  public var id: String { email }
}

/// A label on a commit: head, branch, remote or tag, `current` marking the checked-out branch.
public struct GitPill: Decodable, Sendable, Hashable {
  public let kind: String
  public let name: String
  public let current: Bool?
}

/// A line in a graph row between two lanes, in its top or bottom half.
public struct GitSegment: Decodable, Sendable, Hashable {
  public enum Half: String, OpenEnum, Sendable {
    case top, bottom, unknown

    public init(unknown: String) { self = .unknown }
  }

  public let from: Int
  public let to: Int
  public let half: Half
  /// A theme palette colour's name, which stays with a line of history from row to row.
  public let color: String
}

/// A commit as the server lays it out in the graph: its node's lane and colour, the lines through its
/// row, and how many lines the overflow lane folds in here.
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
  /// Outside the focused branches' history or by an author not picked, drawn faded.
  public let dim: Bool
}

/// The commits a search found, in graph order, each with its row counting from the first page's first.
public struct GitGraphSearch: Decodable, Sendable, Hashable {
  public struct Match: Decodable, Sendable, Hashable {
    public let id: String
    public let row: Int
  }

  public let total: Int
  public let matches: [Match]
}

/// One page of the graph, newest first, and the cursor for the next.
public struct GitGraphPage: Decodable, Sendable, Hashable {
  public let rows: [GitGraphRow]
  /// What the query found, on the first page only.
  public let search: GitGraphSearch?
  public let lanes: Int
  public let overflow: Int?
  public let hidden: Int
  public let cursor: String?
}

/// A branch, remote branch or tag.
public struct GitRef: Decodable, Sendable, Hashable, Identifiable {
  public let kind: String
  public let name: String
  public let current: Bool?
  /// The worktree it's checked out in, other than this one.
  public let worktree: String?

  public var id: String { "\(kind):\(name)" }
}

public struct GitRefsPage: Decodable, Sendable, Hashable {
  public let refs: [GitRef]
  public let cursor: String?
}

/// Everyone who authored commits on any branch, remote branch or tag, latest commit first.
public struct GitAuthorsPage: Decodable, Sendable, Hashable {
  public let authors: [GitPerson]
  public let cursor: String?
}

/// What the history searches for and narrows to, as the server reads it: a search by SHA, message or
/// author, authors by email, and branches to focus on, with the rest faded or left out.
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

/// Something the panel asks of a checkout, as the JSON the server reads, so an alternative a preview
/// offers goes back exactly as it came.
public struct GitAction: Codable, Sendable, Hashable {
  public let json: JSONValue

  public init(from decoder: any Decoder) throws { json = try JSONValue(from: decoder) }

  public func encode(to encoder: any Encoder) throws { try json.encode(to: encoder) }

  private init(_ kind: String, _ fields: [String: JSONValue] = [:]) {
    json = .object(fields.merging(["kind": .string(kind)]) { _, kind in kind })
  }

  public var kind: String { json["kind"]?.string ?? "" }

  /// Files and folders by path.
  public static func stage(_ paths: [String]) -> Self { Self("stage", selection(paths)) }
  public static func unstage(_ paths: [String]) -> Self { Self("unstage", selection(paths)) }
  public static func discard(_ paths: [String]) -> Self { Self("discard", selection(paths)) }
  public static func commit(_ message: String) -> Self { Self("commit", ["message": .string(message)]) }
  public static let pull = Self("pull")
  public static func push(_ branch: String, to remote: String, force: Bool = false) -> Self {
    Self("push", ["branch": .string(branch), "remote": .string(remote), "force": .bool(force)])
  }
  public static func rebase(onto: String) -> Self { Self("rebase", ["onto": .string(onto)]) }
  public static func createBranch(_ name: String, at: String) -> Self {
    Self("branch-create", ["name": .string(name), "at": .string(at)])
  }
  public static func deleteBranch(_ name: String) -> Self { Self("branch-delete", ["name": .string(name)]) }
  public static let `continue` = Self("continue")
  public static let abort = Self("abort")

  private static func selection(_ paths: [String]) -> [String: JSONValue] {
    ["selection": .object(["paths": .array(paths.map(JSONValue.string))])]
  }
}

/// What an action would do, said for the owner. One that loses anything runs only with `confirm`.
public struct GitPreview: Decodable, Sendable, Hashable {
  public let summary: String
  /// Why it can't run now.
  public let refused: String?
  public let lost: [String]
  /// The lines it carries, like each commit a push sends up.
  public let details: [String]?
  public let conflicts: [String]?
  public let undoable: Bool
  public let confirm: String?
  public let alternatives: [Alternative]

  /// An action to offer instead, with its label for a menu.
  public struct Alternative: Decodable, Sendable, Hashable {
    public let label: String
    public let action: GitAction
  }
}

public struct GitActionRequest: Encodable, Sendable {
  public let action: GitAction
  public let confirm: String?
  /// Runs it while an agent works in the checkout.
  public let override: Bool

  public init(action: GitAction, confirm: String? = nil, override: Bool = false) {
    self.action = action
    self.confirm = confirm
    self.override = override
  }
}

/// How an action went.
public enum GitActionResult: Decodable, Sendable, Hashable {
  /// `undo` names the entry it made, when it moved history.
  case done(message: String, undo: String?)
  /// It changed nothing: agent-running, confirm, changed or not-allowed.
  case refused(reason: String, message: String)
  /// It left an operation waiting on conflicts.
  case stopped(message: String, operation: GitOperation)
  /// Git's own words, like a hook's.
  case failed(message: String, output: String)

  private enum Keys: String, CodingKey { case outcome, message, undo, reason, operation, output }

  public init(from decoder: any Decoder) throws {
    let container = try decoder.container(keyedBy: Keys.self)
    let message = try container.decode(String.self, forKey: .message)

    switch try container.decode(String.self, forKey: .outcome) {
    case "done": self = .done(message: message, undo: try container.decodeIfPresent(String.self, forKey: .undo))
    case "refused": self = .refused(reason: try container.decode(String.self, forKey: .reason), message: message)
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

/// The conversation asked to commit, resolve or explain: a chat's own, or one started in a Code folder.
public struct GitAsked: Decodable, Sendable, Hashable {
  public let key: String
}

/// A commit as a screen names it: its whole id, its short one and its subject.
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

/// What a written commit id names in a checkout: one commit, none, or several it can't tell apart.
public struct GitResolvedCommit: Decodable, Sendable, Hashable {
  public let state: String
  public let id: String?
  public let short: String?
  public let subject: String?

  /// The commit, when the id names exactly one.
  public var commit: GitCommitRef? {
    guard state == "found", let id, let short, let subject else { return nil }

    return GitCommitRef(id: id, short: short, subject: subject)
  }
}

/// Each id asked about, as it was asked, with what it names.
public struct GitResolved: Decodable, Sendable {
  public let commits: [String: GitResolvedCommit]
}

/// The words a message may name commits by, once each and in order, found as the web finds them.
public enum CommitMentions {
  private static let pattern = try? NSRegularExpression(pattern: Contract.shared.git.commitInText)

  public static func candidates(_ text: String) -> [String] {
    let found = pattern?.matches(in: text, range: NSRange(text.startIndex..., in: text)) ?? []
    var seen = Set<String>()

    return found.compactMap { Range($0.range, in: text).map { String(text[$0]) } }.filter { seen.insert($0).inserted }
  }
}

/// The Git panel's routes, each with its method, from `GIT_ROUTES` in the contract.
struct GitContract: Decodable, Sendable {
  struct Routes: Decodable, Sendable {
    let status, graph, refs, authors, preview, action, undo, ask, resolve: Route
  }

  struct Route: Decodable, Sendable {
    let method: String
    let path: String
  }

  let routes: Routes
  /// Where a message may name a commit, as the web finds them.
  let commitInText: String
}

extension VisorClient {
  /// The phone draws at most this many lanes, the overflow lane included, and the server folds the rest.
  public static let gitLanes = 3

  private func git<T: Decodable>(
    _ route: KeyPath<GitContract.Routes, GitContract.Route>, _ target: GitTarget, _ query: [(String, String)] = [],
    body: (some Encodable)? = String?.none
  ) async throws -> T {
    let route = Contract.shared.git.routes[keyPath: route]
    let pairs = [target.query] + query.map { (key: $0.0, value: $0.1) }
    let path = route.path + "?" + pairs.map { "\(Self.escape($0.key))=\(Self.escape($0.value))" }.joined(separator: "&")
    let (data, _) = try await data(
      for: request(path, method: route.method, body: try body.map { try JSONEncoder().encode($0) }))

    return try JSONDecoder().decode(T.self, from: data)
  }

  public func gitStatus(_ target: GitTarget) async throws -> GitStatus { try await git(\.status, target) }

  /// A page of this branch's graph, or every branch's, after `cursor`, searched and narrowed by
  /// `filters`. A 409 means start again.
  public func gitGraph(
    _ target: GitTarget, all: Bool = false, filters: GitHistoryFilters = .init(), cursor: String? = nil
  ) async throws -> GitGraphPage {
    try await git(
      \.graph, target,
      [("scope", all ? "all" : "branch"), ("lanes", String(Self.gitLanes))] + filters.pairs
        + (cursor.map { [("cursor", $0)] } ?? []))
  }

  /// A page of the authors whose name or email holds `query`, latest commit first.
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

  /// Asks Visor to commit the changes, resolve the conflicts or explain `commit`, answering the
  /// conversation asked.
  public func gitAsk(_ target: GitTarget, _ intent: GitAskIntent, commit: String? = nil) async throws -> GitAsked {
    try await git(\.ask, target, body: GitAskBody(intent: intent, commit: commit))
  }

  /// Which of a message's ids name a commit in the target's checkout, up to 50 at once.
  public func gitResolve(_ target: GitTarget, _ hashes: [String]) async throws -> GitResolved {
    nonisolated struct Body: Encodable { let hashes: [String] }

    return try await git(\.resolve, target, body: Body(hashes: hashes))
  }
}

public enum GitAskIntent: String, Encodable, Sendable {
  case commit, resolve, explain
}

/// What Ask Visor sends: the intent, and for `explain` the commit's whole id.
public struct GitAskBody: Encodable, Sendable, Equatable {
  public let intent: GitAskIntent
  public let commit: String?
}
