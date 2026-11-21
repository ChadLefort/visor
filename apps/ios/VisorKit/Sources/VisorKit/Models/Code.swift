import Foundation

/// A folder Visor can show the files of: a project, repository or worktree, from `/api/code/folders`.
public struct CodeFolder: Decodable, Sendable, Hashable, Identifiable {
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
  /// Real folders with nothing in them, which the file list can't show.
  public let folders: [String]?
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

/// A file as it was at HEAD, or why there isn't one, from `/api/code/head`.
public struct CodeHead: Decodable, Sendable, Hashable {
  public let text: String?
  public let unavailable: String?
}

/// One line of a diff: kept, added or removed, with its number in the new file when it has one.
public struct DiffLine: Sendable, Hashable, Identifiable {
  public let id: Int
  public let kind: PatchFile.Line.Kind
  public let text: String
  public let number: Int?

  /// The lines of `now` against `before`, removals before the additions that replace them.
  public static func diff(from before: String, to now: String) -> [DiffLine] {
    let old = before.components(separatedBy: "\n")
    let new = now.components(separatedBy: "\n")
    let changes = new.difference(from: old)
    var removed = Set<Int>()
    var added = Set<Int>()

    for change in changes {
      switch change {
      case .remove(let offset, _, _): removed.insert(offset)
      case .insert(let offset, _, _): added.insert(offset)
      }
    }

    var lines: [DiffLine] = []
    var oldIndex = 0
    var newIndex = 0

    func append(_ kind: PatchFile.Line.Kind, _ text: String, _ number: Int?) {
      lines.append(DiffLine(id: lines.count, kind: kind, text: text, number: number))
    }

    while oldIndex < old.count || newIndex < new.count {
      if oldIndex < old.count, removed.contains(oldIndex) {
        append(.removed, old[oldIndex], nil)
        oldIndex += 1
      } else if newIndex < new.count, added.contains(newIndex) {
        append(.added, new[newIndex], newIndex + 1)
        newIndex += 1
      } else {
        if newIndex < new.count { append(.context, new[newIndex], newIndex + 1) }

        oldIndex += 1
        newIndex += 1
      }
    }

    return lines
  }
}
