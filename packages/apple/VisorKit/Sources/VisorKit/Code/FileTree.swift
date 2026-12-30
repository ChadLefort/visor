import Foundation

// oxlint-disable-next-line visor/comments -- kept in step with the web's tree by shared fixtures
/// Mirrors the web's file tree (`@pierre/trees` in `DirectoryTree.tsx`); `file-tree.fixtures.json` holds both
/// to the same rows.
public struct FileTree: Sendable {
  public struct Row: Sendable, Hashable, Identifiable {
    public enum Kind: Sendable, Hashable {
      case file
      case directory
    }

    public let path: String
    public let name: String
    public let depth: Int
    public let kind: Kind
    public let status: String?
    public let holdsChanges: Bool
    public let isOpen: Bool

    public var id: String { path }
  }

  private struct Node: Sendable {
    let path: String
    let name: String
    let kind: Row.Kind
    let status: String?
    let holdsChanges: Bool
    let children: [Node]
  }

  private let roots: [Node]

  public init(_ tree: CodeTree) {
    self.init(files: tree.files.map { ($0.path, $0.status) }, directories: tree.folders ?? [])
  }

  public init(changed files: [some ChangedFile]) {
    self.init(files: files.map { ($0.path, $0.change) }, directories: [])
  }

  init(files: [(path: String, status: String?)], directories: [String]) {
    let root = Builder(path: "", name: "")

    for file in files { root.add(file.path, status: file.status, isDirectory: false) }

    for directory in directories { root.add(directory, status: nil, isDirectory: true) }

    roots = root.nodes()
  }

  public var allDirectories: Set<String> {
    var paths = Set<String>()

    func walk(_ nodes: [Node]) {
      for node in nodes where node.kind == .directory {
        paths.insert(node.path)
        walk(node.children)
      }
    }

    walk(roots)

    return paths
  }

  public var files: [Row] {
    rows(shown: nil, open: allDirectories).filter { $0.kind == .file }
      .map {
        Row(
          path: $0.path, name: $0.name, depth: 0, kind: .file, status: $0.status, holdsChanges: $0.holdsChanges,
          isOpen: false)
      }
      .sorted { $0.path < $1.path }
  }

  public func rows(_ browsing: Browsing) -> [Row] {
    let search = Self.normalize(browsing.query)

    guard !search.isEmpty else { return rows(shown: nil, open: browsing.open) }

    var shown = Set<String>()

    func markMatches(_ nodes: [Node]) -> Bool {
      var anyMatch = false

      for node in nodes {
        let childMatched = node.kind == .directory ? markMatches(node.children) : false
        let haystack = node.kind == .directory ? "\(node.path)/" : node.path
        // oxlint-disable-next-line visor/comments -- NSString's search is over three times as fast as Swift's here
        // This runs on every path for each letter typed, so it searches as NSString, which is much faster.
        let selfMatched = (haystack.lowercased() as NSString).contains(search)

        if selfMatched || childMatched {
          shown.insert(node.path)
          anyMatch = true
        }
      }

      return anyMatch
    }

    _ = markMatches(roots)

    return rows(shown: shown, open: shown.subtracting(browsing.closedInSearch))
  }

  public static func normalize(_ query: String) -> String {
    query.trimmingCharacters(in: .whitespacesAndNewlines).replacingOccurrences(of: "\\", with: "/").lowercased()
  }

  private func rows(shown: Set<String>?, open: Set<String>) -> [Row] {
    var rows: [Row] = []

    func walk(_ nodes: [Node], depth: Int) {
      for node in nodes where shown?.contains(node.path) ?? true {
        let isOpen = node.kind == .directory && open.contains(node.path)

        rows.append(
          Row(
            path: node.path, name: node.name, depth: depth, kind: node.kind, status: node.status,
            holdsChanges: node.holdsChanges, isOpen: isOpen))

        if isOpen { walk(node.children, depth: depth + 1) }
      }
    }

    walk(roots, depth: 0)

    return rows
  }

  private final class Builder {
    let path: String
    let name: String
    var directories: [String: Builder] = [:]
    var files: [String: String?] = [:]

    init(path: String, name: String) {
      self.path = path
      self.name = name
    }

    func add(_ fullPath: String, status: String?, isDirectory: Bool) {
      var current = self
      let parts = fullPath.split(separator: "/")

      guard !parts.isEmpty else { return }

      let lastIndex = parts.count - 1

      for (index, segment) in parts.enumerated() {
        let part = String(segment)

        if index == lastIndex, !isDirectory {
          current.files[part] = status

          return
        }

        if let existing = current.directories[part] {
          current = existing
        } else {
          let nextPath = current.path.isEmpty ? part : "\(current.path)/\(part)"
          let created = Builder(path: nextPath, name: part)

          current.directories[part] = created
          current = created
        }
      }
    }

    func nodes() -> [Node] {
      let directoryNodes = FileTree.sortedKeys(directories.keys).compactMap { directories[$0]?.node() }
      let fileNodes = FileTree.sortedKeys(files.keys).map { name in
        let status = files[name] ?? nil

        return Node(
          path: path.isEmpty ? name : "\(path)/\(name)", name: name, kind: .file, status: status,
          holdsChanges: status != nil, children: [])
      }

      return directoryNodes + fileNodes
    }

    func node() -> Node {
      let children = nodes()
      let holdsChanges = children.contains(where: \.holdsChanges)

      if children.count == 1, let only = children.first, only.kind == .directory {
        return Node(
          path: only.path, name: "\(name)/\(only.name)", kind: .directory, status: nil, holdsChanges: holdsChanges,
          children: only.children)
      }

      return Node(path: path, name: name, kind: .directory, status: nil, holdsChanges: holdsChanges, children: children)
    }
  }
}

extension FileTree {
  public struct Browsing: Sendable {
    public var open: Set<String>
    public var query = "" {
      didSet { if query != oldValue { closedInSearch = [] } }
    }
    fileprivate var closedInSearch: Set<String> = []

    public init(open: Set<String> = [], query: String = "") {
      self.open = open
      self.query = query
    }

    public var searching: Bool { !FileTree.normalize(query).isEmpty }

    public mutating func toggle(_ directory: String) {
      if searching {
        closedInSearch.formSymmetricDifference([directory])
      } else {
        open.formSymmetricDifference([directory])
      }
    }
  }
}

// oxlint-disable-next-line visor/comments -- @pierre/path-store sorts by UTF-16 code units
// Mirrors `@pierre/path-store`'s `sort.ts`, which compares by UTF-16 code units, as JavaScript does.
extension FileTree {
  private enum Token: Equatable {
    case text(String)
    case number(Double)
  }

  private enum SortKey {
    case asciiPlain(lower: [UInt8], original: String)
    case general(lower: String, tokens: [Token], original: String)

    init(_ value: String) {
      var lower: [UInt8] = []
      var plainAscii = true

      lower.reserveCapacity(value.utf8.count)

      for byte in value.utf8 {
        if byte >= 128 || (byte >= 48 && byte <= 57) {
          plainAscii = false
          break
        }

        lower.append(byte >= 65 && byte <= 90 ? byte + 32 : byte)
      }

      if plainAscii {
        self = .asciiPlain(lower: lower, original: value)
      } else {
        let lowercased = value.lowercased()

        self = .general(lower: lowercased, tokens: FileTree.tokens(lowercased), original: value)
      }
    }

    var original: String {
      switch self {
      case .asciiPlain(_, let original), .general(_, _, let original): original
      }
    }

    var lowerString: String {
      switch self {
      case .asciiPlain(let lower, _): String(decoding: lower, as: UTF8.self)
      case .general(let lower, _, _): lower
      }
    }

    var tokenList: [Token] {
      switch self {
      case .asciiPlain(let lower, _): [.text(String(decoding: lower, as: UTF8.self))]
      case .general(_, let tokens, _): tokens
      }
    }

    static func precedes(_ left: SortKey, _ right: SortKey) -> Bool {
      if case .asciiPlain(let leftLower, let leftOrig) = left, case .asciiPlain(let rightLower, let rightOrig) = right {
        if leftLower != rightLower { return leftLower.lexicographicallyPrecedes(rightLower) }

        return leftOrig.utf8.lexicographicallyPrecedes(rightOrig.utf8)
      }

      let lowerLeft = left.lowerString
      let lowerRight = right.lowerString
      let leftTokens = left.tokenList
      let rightTokens = right.tokenList

      if leftTokens.count == 1, rightTokens.count == 1, case .text = leftTokens[0], case .text = rightTokens[0] {
        if lowerLeft != lowerRight { return FileTree.less(lowerLeft, lowerRight) }
      } else {
        let order = FileTree.compare(leftTokens, rightTokens)

        if order != 0 { return order < 0 }

        if lowerLeft != lowerRight { return FileTree.less(lowerLeft, lowerRight) }
      }

      return FileTree.less(left.original, right.original)
    }
  }

  private static func sortedKeys(_ keys: some Collection<String>) -> [String] {
    guard keys.count > 1 else { return Array(keys) }

    return keys.map(SortKey.init).sorted(by: SortKey.precedes).map(\.original)
  }

  private static func tokens(_ value: String) -> [Token] {
    let units = Array(value.utf16)
    var tokens: [Token] = []
    var start = 0
    var index = 0

    func text(_ from: Int, _ to: Int) -> Token { .text(String(decoding: units[from..<to], as: UTF16.self)) }

    func isDigit(_ unit: UInt16) -> Bool { unit >= 48 && unit <= 57 }

    while index < units.count {
      while index < units.count, !isDigit(units[index]) { index += 1 }

      if index >= units.count { break }

      if index > start { tokens.append(text(start, index)) }

      // A Double, as JavaScript counts, so a long run of digits can't overflow.
      var number = 0.0

      while index < units.count, isDigit(units[index]) {
        number = number * 10 + Double(units[index] - 48)
        index += 1
      }

      tokens.append(.number(number))
      start = index
    }

    if start < units.count || tokens.isEmpty { tokens.append(text(start, units.count)) }

    return tokens
  }

  private static func less(_ left: String, _ right: String) -> Bool {
    left.utf16.lexicographicallyPrecedes(right.utf16)
  }

  private static func spelled(_ token: Token) -> String {
    switch token {
    case .text(let text): text
    case .number(let number): number.isFinite ? String(format: "%.0f", number) : "Infinity"
    }
  }

  private static func compare(_ left: [Token], _ right: [Token]) -> Int {
    for (one, other) in zip(left, right) where one != other {
      if case .number(let a) = one, case .number(let b) = other { return a < b ? -1 : 1 }

      let a = spelled(one)
      let b = spelled(other)

      if a != b { return less(a, b) ? -1 : 1 }
    }

    if left.count != right.count { return left.count < right.count ? -1 : 1 }

    return 0
  }
}
