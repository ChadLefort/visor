import Foundation

/// A conversation's changes as the server diffs its worktree, `WorkspaceDiffSchema`.
public struct WorkspaceDiff: Decodable, Sendable, Hashable {
  /// working, branch or base.
  public let scope: String
  public let available: Bool
  public let reason: String?
  public let patch: String?
  public let branch: String?
  public let base: String?
  /// For `base`: the branch compared against.
  public let baseBranch: String?
  public let untracked: [String]?
}

/// One file in a unified diff: where it was and is, what happened to it, and its hunks.
public struct PatchFile: Sendable, Hashable, Identifiable {
  public enum Change: String, Sendable { case added, deleted, renamed, modified }

  public struct Line: Sendable, Hashable {
    public enum Kind: Sendable { case context, added, removed, note }

    public let kind: Kind
    public let text: String
    public let old: Int?
    public let new: Int?
  }

  public struct Hunk: Sendable, Hashable {
    public let header: String
    public var lines: [Line]
  }

  public var path: String
  public var oldPath: String?
  public var change: Change = .modified
  public var binary = false
  public var hunks: [Hunk] = []

  public var id: String { path }
  public var added: Int { hunks.reduce(0) { $0 + $1.lines.filter { $0.kind == .added }.count } }
  public var removed: Int { hunks.reduce(0) { $0 + $1.lines.filter { $0.kind == .removed }.count } }

  /// The files of a `git diff` patch, in its order.
  public static func parse(_ patch: String) -> [PatchFile] {
    var files: [PatchFile] = []
    var old = 0
    var new = 0

    func path(_ raw: Substring, dropping prefix: String) -> String? {
      let value = String(raw).trimmingCharacters(in: .whitespaces)

      if value == "/dev/null" { return nil }

      return value.hasPrefix(prefix) ? String(value.dropFirst(prefix.count)) : value
    }

    for line in patch.split(separator: "\n", omittingEmptySubsequences: false) {
      if line.hasPrefix("diff --git ") {
        let parts = line.dropFirst("diff --git ".count).components(separatedBy: " b/")

        files.append(PatchFile(path: parts.count > 1 ? parts[parts.count - 1] : String(line)))

        continue
      }

      guard var file = files.popLast() else { continue }

      defer { files.append(file) }

      if file.hunks.isEmpty
        || !(line.hasPrefix(" ") || line.hasPrefix("+") || line.hasPrefix("-") || line.hasPrefix("\\")
          || line.hasPrefix("@@"))
        || (file.hunks.isEmpty && (line.hasPrefix("+++ ") || line.hasPrefix("--- ")))
      {
        if line.hasPrefix("new file mode") {
          file.change = .added
        } else if line.hasPrefix("deleted file mode") {
          file.change = .deleted
        } else if line.hasPrefix("rename from ") {
          file.oldPath = String(line.dropFirst("rename from ".count))
          file.change = .renamed
        } else if line.hasPrefix("rename to ") {
          file.path = String(line.dropFirst("rename to ".count))
        } else if line.hasPrefix("Binary files") {
          file.binary = true
        } else if line.hasPrefix("+++ "), file.hunks.isEmpty, let to = path(line.dropFirst(4), dropping: "b/") {
          file.path = to
        } else if !line.hasPrefix("@@") {
          continue
        }
      }

      if line.hasPrefix("@@") {
        let numbers = line.split(separator: " ").dropFirst().prefix(2).map {
          Int($0.dropFirst().split(separator: ",").first ?? "") ?? 1
        }

        old = numbers.first ?? 1
        new = numbers.count > 1 ? numbers[1] : 1
        file.hunks.append(Hunk(header: String(line), lines: []))

        continue
      }

      guard !file.hunks.isEmpty, let first = line.first else { continue }

      let text = String(line.dropFirst())
      var hunk = file.hunks.removeLast()

      switch first {
      case "+":
        hunk.lines.append(Line(kind: .added, text: text, old: nil, new: new))
        new += 1
      case "-":
        hunk.lines.append(Line(kind: .removed, text: text, old: old, new: nil))
        old += 1
      case "\\":
        hunk.lines.append(Line(kind: .note, text: text.trimmingCharacters(in: .whitespaces), old: nil, new: nil))
      default:
        hunk.lines.append(Line(kind: .context, text: text, old: old, new: new))
        old += 1
        new += 1
      }

      file.hunks.append(hunk)
    }

    return files
  }
}
