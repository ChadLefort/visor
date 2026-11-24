import Foundation

public protocol ChangedFile: Identifiable, Sendable {
  var path: String { get }
  var from: String? { get }
  /// added, deleted, renamed or modified.
  var change: String { get }
  var counts: (added: Int, removed: Int)? { get }
}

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
  public let unavailable: String?
  public let active: String?

  public static func commitScope(_ id: String) -> String { "commit:\(id)" }
}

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
