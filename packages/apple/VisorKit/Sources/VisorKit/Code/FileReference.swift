import Foundation

public struct FileReference: Sendable, Hashable {
  public static let scheme = "visor-file"

  public let file: String
  public let line: Int?

  public init(file: String, line: Int?) {
    self.file = file
    self.line = line
  }

  public init?(_ url: URL) {
    guard url.scheme == Self.scheme, let parts = URLComponents(url: url, resolvingAgainstBaseURL: false) else {
      return nil
    }

    self.init(file: String(parts.path.dropFirst()), line: parts.fragment.flatMap(Int.init))
  }

  public var url: URL? {
    var parts = URLComponents()

    parts.scheme = Self.scheme
    parts.path = "/" + file
    parts.fragment = line.map(String.init)

    return parts.url
  }

  public static func candidates(_ text: String) -> [String] {
    guard text.contains("`") else { return [] }

    var seen = Set<String>()

    return text.matches(of: /`([^`\n]+)`/).map { String($0.1) }.filter { read($0) != nil && seen.insert($0).inserted }
  }

  @concurrent
  public static func resolve(
    _ texts: [String], in directory: String, files: [CodeTree.Entry]
  ) async
    -> [String: FileReference]
  {
    let paths = files.map(\.path)

    return texts.reduce(into: [:]) { found, text in
      found[text] = resolve(text, in: directory, paths: paths)
    }
  }

  static func resolve(_ text: String, in directory: String, paths: [String]) -> FileReference? {
    guard let named = read(text), let path = projectFile(directory, named.file) else { return nil }

    let suffix = "/" + path
    let matches = paths.filter { $0 == path || $0.hasSuffix(suffix) }

    guard let file = matches.first(where: { $0 == path }) ?? (matches.count == 1 ? matches.first : nil) else {
      return nil
    }

    return FileReference(file: file, line: named.line)
  }

  private static func read(_ text: String) -> FileReference? {
    let named = /([A-Za-z0-9_@.\/+\-]*(?:\.[A-Za-z0-9_]+|\/[A-Za-z0-9_.+\-]+))(?::(\d+)(?:[\-:]\d+)?)?/

    return text.wholeMatch(of: named).map { FileReference(file: String($0.1), line: $0.2.flatMap { Int($0) }) }
  }

  private static func projectFile(_ directory: String, _ path: String) -> String? {
    let shown = RunsIn.shown(directory)
    let root = (shown.hasSuffix("/") ? String(shown.dropLast()) : shown) + "/"
    let relative = String(
      path.hasPrefix(root) ? path.dropFirst(root.count) : path.hasPrefix("./") ? path.dropFirst(2) : path[...])

    guard !relative.isEmpty, !relative.hasPrefix("/"), !relative.hasPrefix("~"),
      !relative.split(separator: "/").contains("..")
    else { return nil }

    return relative
  }
}
