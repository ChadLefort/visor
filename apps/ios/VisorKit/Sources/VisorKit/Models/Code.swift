import Foundation

/// A folder Visor can show the files of: a project, repository or worktree, from `/api/code/folders`.
public struct CodeFolder: Codable, Sendable, Hashable, Identifiable {
  public let path: String
  public let name: String
  public let detail: String?

  public var id: String { path }

  public init(path: String, name: String, detail: String? = nil) {
    self.path = path
    self.name = name
    self.detail = detail
  }
}

/// A folder's files and their git state, from `/api/code/tree`.
public struct CodeTree: Decodable, Sendable, Hashable {
  public struct Entry: Decodable, Sendable, Hashable, Identifiable {
    public let path: String
    /// modified, untracked, added, deleted or renamed; none when the file is unchanged.
    public let status: String?

    public var id: String { path }
    public var name: String { path.split(separator: "/").last.map(String.init) ?? path }
    public var directory: String {
      let parts = path.split(separator: "/")

      return parts.count > 1 ? parts.dropLast().joined(separator: "/") : ""
    }
  }

  public let files: [Entry]
  public let truncated: Bool?
}

/// A file's text as it is now, from `/api/code/file`.
public struct CodeFile: Decodable, Sendable, Hashable {
  public let path: String
  public let size: Int?
  public let text: String?
  /// What a save names, so one made over a newer copy on disk is refused rather than lost.
  public let revision: String?
}
