import Observation
import VisorKit

final class DiffColors {
  // oxlint-disable-next-line visor/comments -- Observation redraws every view that read the property a change touches
  /// One file's colors, on their own so that only the views showing that file draw again when they arrive.
  @Observable
  final class File {
    fileprivate(set) var highlight: CodeHighlight?
  }

  struct Look: Equatable {
    let theme: String?
    let hunks: [PatchFile.Hunk]
  }

  private static let rest = Duration.milliseconds(80)

  private var files: [String: File] = [:]

  subscript(_ path: String) -> File {
    if let known = files[path] { return known }

    let file = File()

    files[path] = file

    return file
  }

  /// What a file's colors are made from, so a view colors it again when any of it changes.
  static func look(of file: PatchFile) -> Look { Look(theme: ThemeStore.shared.theme.syntax, hunks: file.hunks) }

  func keep(for files: [PatchFile], after old: [PatchFile]) {
    let before = Dictionary(old.map { ($0.path, $0.hunks) }, uniquingKeysWith: { first, _ in first })
    let same = Set(files.lazy.filter { before[$0.path] == $0.hunks }.map(\.path))

    for (path, file) in self.files where !same.contains(path) { file.highlight = nil }
  }

  func set(_ highlight: CodeHighlight, for path: String) { self[path].highlight = highlight }

  func highlight(_ file: PatchFile, client: VisorClient?) async -> CodeHighlight? {
    let shown = self[file.path].highlight?.theme

    guard shown == nil || shown != ThemeStore.shared.theme.syntax, !file.hunks.isEmpty else { return nil }

    // oxlint-disable-next-line visor/comments -- SwiftUI cancels a view's task once a lazy stack drops the view
    // A file scrolled past is dropped within this wait, so its colors never queue ahead of the ones being read.
    guard (try? await Task.sleep(for: Self.rest)) != nil else { return nil }

    return await Highlighter.highlight(.init(text: Self.text(of: file.hunks), path: file.path), client: client)
  }

  @concurrent
  nonisolated private static func text(of hunks: [PatchFile.Hunk]) async -> String {
    hunks.flatMap { $0.lines.lazy.filter { $0.kind != .note }.map(\.text) }.joined(separator: "\n")
  }
}
