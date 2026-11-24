import Foundation

/// A file a diff changed, as the changed files' tree lists it.
public protocol ChangedFile: Identifiable, Sendable {
  var path: String { get }
  /// Where a renamed file was.
  var from: String? { get }
  /// added, deleted, renamed or modified.
  var change: String { get }
  /// Lines added and removed, which Git doesn't count for binary and untracked files.
  var counts: (added: Int, removed: Int)? { get }
}

/// A conversation's diff as its page reports it (`diff/phone-diff.ts`): the comparison showing, the
/// ones to pick from, and the files it changed, for the app's bar and its changed files' tree.
public struct DiffChangesReport: Decodable, Sendable, Hashable {
  public struct Scope: Decodable, Sendable, Hashable, Identifiable {
    /// working, branch, base or `commit:<id>`.
    public let id: String
    public let label: String
  }

  public struct File: Decodable, Sendable, Hashable, ChangedFile {
    public let path: String
    public let from: String?
    public let change: String
    public let added: Int
    public let removed: Int

    public var id: String { path }
    public var counts: (added: Int, removed: Int)? { (added, removed) }
  }

  public let scope: String
  public let scopes: [Scope]
  public let files: [File]
  /// Why the server can't make the comparison, in its words.
  public let unavailable: String?
  /// The file picked last.
  public let active: String?

  /// The comparison from a commit to the working tree.
  public static func commitScope(_ id: String) -> String { "commit:\(id)" }
}

/// A commit's page as it reports itself (`code/phone-protocol.ts`): the files the commit changed and
/// the one in view.
public struct GitCommitReport: Decodable, Sendable, Hashable {
  public let id: String
  public let files: [DiffChangesReport.File]
  public let active: String?
}

/// A file's diff page: which side it shows, staged or unstaged, and how many hunks are left on it.
public struct GitFileReport: Decodable, Sendable, Hashable {
  public let path: String
  public let side: String
  public let hunks: Int
}
