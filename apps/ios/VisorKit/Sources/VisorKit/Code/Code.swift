import Foundation

public struct CodeDirectory: Decodable, Sendable, Hashable, Identifiable {
  public let path: String
  public let name: String
  public let detail: String?
  public let mainCheckout: String?

  public var id: String { path }
  public var projectPath: String { mainCheckout ?? path }

  public init(path: String, name: String, detail: String? = nil, mainCheckout: String? = nil) {
    self.path = path
    self.name = name
    self.detail = detail
    self.mainCheckout = mainCheckout
  }
}

public struct CodeTree: Decodable, Sendable, Hashable {
  public struct Entry: Decodable, Sendable, Hashable, Identifiable {
    public let path: String
    public let status: String?

    public var id: String { path }
    public var name: String { path.split(separator: "/").last.map(String.init) ?? path }
  }

  public let files: [Entry]
  public let folders: [String]?
  public let truncated: Bool?
}

public struct CodeFile: Decodable, Sendable, Hashable {
  public let path: String
  public let size: Int?
  public let text: String?
  /// What a save names, so one made over a newer copy on disk is refused rather than lost.
  public let revision: String?
  public let unavailable: String?
  public let large: Bool?
  public let highlight: CodeHighlight?
}

public enum CodeSearchMode: String, Sendable, Hashable, CaseIterable {
  case files
  case plain
  case regex
  case fuzzy
}

public struct CodeGrepOptions: Sendable, Hashable {
  public var matchCase: Bool
  public var wholeWord: Bool
  public var paths: String

  public init(matchCase: Bool = false, wholeWord: Bool = false, paths: String = "") {
    self.matchCase = matchCase
    self.wholeWord = wholeWord
    self.paths = paths
  }
}

public struct CodeLineMatch: Decodable, Sendable, Hashable {
  public let path: String
  public let line: Int
  public let text: String
  public let ranges: [[Int]]
}

public enum CodeSearch: Decodable, Sendable, Hashable {
  case files(files: [CodeTree.Entry], total: Int, line: Int?)
  case grep(lines: [CodeLineMatch], error: String?, stoppedEarly: Bool)

  private enum Keys: String, CodingKey { case mode, files, total, line, lines, error, stoppedEarly }

  public init(from decoder: any Decoder) throws {
    let container = try decoder.container(keyedBy: Keys.self)
    let mode = try container.decode(String.self, forKey: .mode)

    switch mode {
    case "files":
      self = .files(
        files: try container.decode([CodeTree.Entry].self, forKey: .files),
        total: try container.decode(Int.self, forKey: .total),
        line: try container.decodeIfPresent(Int.self, forKey: .line))
    case "grep":
      self = .grep(
        lines: try container.decode([CodeLineMatch].self, forKey: .lines),
        error: try container.decodeIfPresent(String.self, forKey: .error),
        stoppedEarly: try container.decodeIfPresent(Bool.self, forKey: .stoppedEarly) ?? false)
    default:
      throw DecodingError.dataCorruptedError(
        forKey: .mode, in: container, debugDescription: "Unknown CodeSearch mode \(mode)")
    }
  }
}

public struct CodeHead: Decodable, Sendable, Hashable {
  public let text: String?
  public let unavailable: String?
}

public struct DiffLine: Sendable, Hashable, Identifiable {
  public let id: Int
  public let kind: PatchFile.Line.Kind
  public let text: String
  public let number: Int?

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

public struct CodeFileSave: Encodable, Sendable {
  public let folder: String
  public let path: String
  public let text: String
  public let revision: String?
  public let format: Bool

  public init(folder: String, path: String, text: String, revision: String?, format: Bool) {
    self.folder = folder
    self.path = path
    self.text = text
    self.revision = revision
    self.format = format
  }
}

extension VisorClient {
  public func codeFile(_ path: String, in directory: String) async throws -> CodeFile {
    try await get(Self.path("/api/code/file", ["folder": directory, "path": path]))
  }

  public func save(_ file: CodeFileSave) async throws -> CodeFile { try await post("/api/code/file", file) }

  public func codeHead(_ path: String, in directory: String) async throws -> CodeHead {
    try await get(Self.path("/api/code/head", ["folder": directory, "path": path]))
  }

  public func searchCode(_ query: String, in directory: String) async throws -> [String] {
    nonisolated struct Found: Decodable {
      struct File: Decodable { let path: String }

      let files: [File]?
    }

    return try await get(Self.path("/api/code/search", ["folder": directory, "q": query]), as: Found.self).files?.map(
      \.path)
      ?? []
  }

  public func codeSearch(
    in directory: String, mode: CodeSearchMode, query: String, options: CodeGrepOptions = .init()
  ) async throws -> CodeSearch {
    var params: [(key: String, value: String)] = [("mode", mode.rawValue), ("folder", directory)]

    if !query.isEmpty { params.append(("q", query)) }

    if mode != .files {
      let trimmedPaths = options.paths.trimmingCharacters(in: .whitespaces)

      if !trimmedPaths.isEmpty { params.append(("paths", trimmedPaths)) }

      if mode != .fuzzy {
        if options.matchCase { params.append(("case", "1")) }

        if options.wholeWord { params.append(("word", "1")) }
      }
    }

    return try await get(Self.path("/api/code/search", params))
  }

  public func highlight(_ request: CodeHighlight.Request) async throws -> CodeHighlight {
    try await post("/api/code/highlight", request)
  }
}
