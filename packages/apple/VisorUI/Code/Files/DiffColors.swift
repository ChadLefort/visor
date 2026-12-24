import VisorKit

/// A diff's colors by file, each kept for as long as its file has the text they were made for.
struct DiffColors {
  struct Look: Equatable {
    let theme: String?
    let hunks: [PatchFile.Hunk]
  }

  private var highlights: [String: CodeHighlight] = [:]

  subscript(_ path: String) -> CodeHighlight? { highlights[path] }

  /// What a file's colors are made from, so a view colors it again when any of it changes.
  static func look(of file: PatchFile) -> Look { Look(theme: ThemeStore.shared.theme.syntax, hunks: file.hunks) }

  mutating func keep(for files: [PatchFile], after old: [PatchFile]) {
    let before = Dictionary(old.map { ($0.path, $0.hunks) }, uniquingKeysWith: { first, _ in first })
    let same = Set(files.lazy.filter { before[$0.path] == $0.hunks }.map(\.path))

    highlights = highlights.filter { same.contains($0.key) }
  }

  mutating func set(_ highlight: CodeHighlight, for path: String) { highlights[path] = highlight }

  func highlight(_ file: PatchFile, client: VisorClient?) async -> CodeHighlight? {
    let shown = highlights[file.path]?.theme

    guard shown == nil || shown != ThemeStore.shared.theme.syntax, !file.hunks.isEmpty else { return nil }

    let text = file.hunks.flatMap { $0.lines.filter { $0.kind != .note }.map(\.text) }.joined(separator: "\n")

    return await Highlighter.highlight(.init(text: text, path: file.path), client: client)
  }
}
