import Foundation

// oxlint-disable-next-line visor/comments
/// A directory's files as the web's file tree lays them out (`@pierre/trees` in `DirectoryTree.tsx`):
/// directories first, then names in natural order, a directory holding only one directory sharing its row, and
/// a search that keeps what matches with the directories it sits in. `file-tree.fixtures.json` holds both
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
  private let searchable: [(text: String, path: String)]

  public init(_ tree: CodeTree) {
    self.init(files: tree.files.map { ($0.path, $0.status) }, directories: tree.folders ?? [])
  }

  public init(changed files: [some ChangedFile]) {
    self.init(files: files.map { ($0.path, $0.change) }, directories: [])
  }

  init(files: [(path: String, status: String?)], directories: [String]) {
    let root = Builder(path: "")

    for file in files { root.add(file.path.split(separator: "/").map(String.init), status: file.status) }

    for directory in directories {
      root.add(directory.split(separator: "/").map(String.init), status: nil, isDirectory: true)
    }

    roots = root.nodes()

    var searchable: [(text: String, path: String)] = files.map { ($0.path.lowercased(), $0.path) }

    root.eachDirectory { searchable.append(("\($0)/".lowercased(), $0)) }
    self.searchable = searchable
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

  public func rows(_ browsing: Browsing) -> [Row] {
    let search = Self.normalize(browsing.query)

    guard !search.isEmpty else { return rows(shown: nil, open: browsing.open) }

    var shown = Set<String>()

    for item in searchable where item.text.contains(search) {
      shown.insert(item.path)

      var parent = item.path

      while let slash = parent.lastIndex(of: "/") {
        parent = String(parent[..<slash])
        shown.insert(parent)
      }
    }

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
    var directories: [String: Builder] = [:]
    var files: [String: String?] = [:]

    init(path: String) { self.path = path }

    func add(_ parts: [String], status: String?, isDirectory: Bool = false) {
      guard let first = parts.first else { return }

      if parts.count == 1, !isDirectory {
        files[first] = status

        return
      }

      let directory = directories[first] ?? Builder(path: path.isEmpty ? first : "\(path)/\(first)")

      directories[first] = directory
      directory.add(Array(parts.dropFirst()), status: status, isDirectory: isDirectory)
    }

    func eachDirectory(_ body: (String) -> Void) {
      for directory in directories.values {
        body(directory.path)
        directory.eachDirectory(body)
      }
    }

    func nodes() -> [Node] {
      let directoryNodes = directories.keys.sorted(by: FileTree.precedes).compactMap { directories[$0]?.node() }
      let fileNodes = files.keys.sorted(by: FileTree.precedes).map { name in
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
      let name = (path as NSString).lastPathComponent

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

// oxlint-disable-next-line visor/comments
// The web tree's sort of names in one directory (`@pierre/path-store`'s `sort.ts`): in lowercase, runs of
// digits as numbers, and by UTF-16 code units, as JavaScript compares strings.
extension FileTree {
  private enum Token: Equatable {
    case text(String)
    case number(Double)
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

  static func precedes(_ left: String, _ right: String) -> Bool {
    let lowerLeft = left.lowercased()
    let lowerRight = right.lowercased()
    let leftTokens = tokens(lowerLeft)
    let rightTokens = tokens(lowerRight)

    if leftTokens.count == 1, rightTokens.count == 1, case .text = leftTokens[0], case .text = rightTokens[0] {
      if lowerLeft != lowerRight { return less(lowerLeft, lowerRight) }
    } else {
      let order = compare(leftTokens, rightTokens)

      if order != 0 { return order < 0 }

      if lowerLeft != lowerRight { return less(lowerLeft, lowerRight) }
    }

    return less(left, right)
  }
}
