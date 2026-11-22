import Foundation

/// A conversation's diff as its page reports it (`diff/phone-diff.ts`): the comparison showing, the
/// ones to pick from, and the files it changed, for the menus in the app's bar.
public struct DiffChangesReport: Decodable, Sendable, Hashable {
  public struct Scope: Decodable, Sendable, Hashable, Identifiable {
    /// working, branch or base.
    public let id: String
    public let label: String
  }

  public struct File: Decodable, Sendable, Hashable, Identifiable {
    public let path: String
    public let name: String
    public let folder: String?
    /// Where a renamed file was.
    public let from: String?
    /// added, deleted, renamed or modified.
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
