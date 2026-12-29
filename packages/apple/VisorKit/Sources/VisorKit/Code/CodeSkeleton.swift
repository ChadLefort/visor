import CoreGraphics

public struct CodeSkeleton: Decodable, Sendable {
  public struct Line: Decodable, Sendable {
    public let indent: Int
    public let length: Int
  }

  struct Entry: Decodable, Sendable {
    let depth: Int
    let directory: Bool
    let length: Int
  }

  public static let shared = Contract.shared.codeSkeleton

  public let lineHeight: CGFloat
  public let gutter: CGFloat
  public let numberEnd: CGFloat
  public let tab: Int
  public let diffFiles: [Int]
  let lines: [Line]
  let tree: [Entry]

  public func line(_ index: Int) -> Line { lines[index % lines.count] }

  public func files(_ count: Int) -> [FileTree.Row] {
    (0..<count).map { index in
      let entry = tree[index % tree.count]

      return FileTree.Row(
        path: "\(index)", name: String(repeating: "x", count: entry.length), depth: entry.depth,
        kind: entry.directory ? .directory : .file, status: nil, holdsChanges: false, isOpen: entry.directory)
    }
  }
}
