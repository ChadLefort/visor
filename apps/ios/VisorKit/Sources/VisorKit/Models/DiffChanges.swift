import Foundation

/// A file a diff changed, as the changed files' tree lists it.
public protocol ChangedFile: Identifiable, Sendable {
  var path: String { get }
  /// Where a renamed file was.
  var from: String? { get }
  /// added, deleted, renamed or modified.
  var change: String { get }
  var added: Int { get }
  var removed: Int { get }
}

/// A conversation's diff as its page reports it (`diff/phone-diff.ts`): the comparison showing, the
/// ones to pick from, and the files it changed, for the app's bar and its changed files' tree.
public struct DiffChangesReport: Decodable, Sendable, Hashable {
  public struct Scope: Decodable, Sendable, Hashable, Identifiable {
    /// working, branch or base.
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
  }

  public let scope: String
  public let scopes: [Scope]
  public let files: [File]
  /// The file picked last.
  public let active: String?
}
