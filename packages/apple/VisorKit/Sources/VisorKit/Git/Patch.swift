import Foundation

public struct PatchFile: Sendable, Hashable, ChangedFile {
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
  public var from: String?
  public var change = "modified"
  public var prevObjectId: String?
  public var newObjectId: String?
  public private(set) var hunks: [Hunk] = []
  public private(set) var added = 0
  public private(set) var removed = 0

  public init(
    path: String, from: String? = nil, change: String = "modified",
    prevObjectId: String? = nil, newObjectId: String? = nil, hunks: [Hunk] = []
  ) {
    self.path = path
    self.from = from
    self.change = change
    self.prevObjectId = prevObjectId
    self.newObjectId = newObjectId
    self.hunks = hunks
    added = hunks.reduce(0) { $0 + $1.lines.count { $0.kind == .added } }
    removed = hunks.reduce(0) { $0 + $1.lines.count { $0.kind == .removed } }
  }

  public var id: String { path }
  public var counts: (added: Int, removed: Int)? { (added, removed) }

  @concurrent
  public static func parsed(_ patch: String) async -> [PatchFile] { parse(patch) }

  public static func parse(_ patch: String) -> [PatchFile] {
    var files: [PatchFile] = []
    var old = 0
    var new = 0

    func path(_ raw: Substring, dropping prefix: String) -> String? {
      let value = String(raw).trimmingCharacters(in: .whitespaces)

      if value == "/dev/null" { return nil }

      return value.hasPrefix(prefix) ? String(value.dropFirst(prefix.count)) : value
    }

    for line in patch.textLines {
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
        if line.hasPrefix("rename from ") {
          file.from = String(line.dropFirst("rename from ".count))
          file.change = "renamed"
        } else if line.hasPrefix("new file mode ") {
          file.change = "added"
        } else if line.hasPrefix("deleted file mode ") {
          file.change = "deleted"
        } else if line.hasPrefix("rename to ") {
          file.path = String(line.dropFirst("rename to ".count))
        } else if line.hasPrefix("index "), file.hunks.isEmpty {
          let spec = line.dropFirst("index ".count).split(separator: " ").first ?? ""
          let ids = spec.components(separatedBy: "..")

          if ids.count == 2 {
            let prev = ids[0]
            let next = ids[1]

            file.prevObjectId = prev.allSatisfy { $0 == "0" } ? nil : prev
            file.newObjectId = next.allSatisfy { $0 == "0" } ? nil : next
          }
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
        file.added += 1
      case "-":
        hunk.lines.append(Line(kind: .removed, text: text, old: old, new: nil))
        old += 1
        file.removed += 1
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
