import Observation
import SwiftUI
import VisorKit

@Observable
final class PatchReview {
  let place = DiffPlace()
  private(set) var files: [PatchFile] = []
  private(set) var colors: [String: CodeHighlight] = [:]
  private(set) var folded: Set<String> = []
  private var viewed: Set<String> = []
  @ObservationIgnored private var rowsCache: [String: [ReviewRow]] = [:]
  @ObservationIgnored private var splitCache: [String: [SplitRow<ReviewRow>]] = [:]
  @ObservationIgnored private var wordCache: [String: [String: Range<Int>]] = [:]

  func show(_ files: [PatchFile]) {
    self.files = files
    rowsCache = [:]
    splitCache = [:]
    wordCache = [:]
    colors = [:]
    viewed = Set(ViewedFiles.read())

    let first = files.first?.path

    folded = Set(
      files.filter { file in
        file.path != first && (isViewed(file) || ViewedFiles.isTestFile(file.path))
      }.map(\.path))

    place.show(files)
  }

  func isViewed(_ file: PatchFile) -> Bool {
    viewed.contains(ViewedFiles.fingerprint(file))
  }

  func mark(_ file: PatchFile, viewed on: Bool) {
    DeskMotion.panel {
      viewed = Set(ViewedFiles.mark(ViewedFiles.fingerprint(file), viewed: on))

      if on { folded.insert(file.path) } else { folded.remove(file.path) }
    }
  }

  func toggleFold(_ file: PatchFile) {
    DeskMotion.panel {
      if folded.remove(file.path) == nil { folded.insert(file.path) }
    }
  }

  func jumpToFile(_ path: String) {
    guard files.contains(where: { $0.path == path }) else { return }

    place.jumpToFile(path)
    unfold()
  }

  func stepFile(_ offset: Int) {
    place.stepFile(offset, in: files)
    unfold()
  }

  func stepChange(_ offset: Int) {
    place.stepChange(offset, in: files)
    unfold()
  }

  private func unfold() {
    if let file = place.file { folded.remove(file) }
  }

  func rows(_ file: PatchFile) -> [ReviewRow] {
    if let cached = rowsCache[file.path] { return cached }

    var index = 0
    let built = file.hunks.enumerated().flatMap { number, hunk in
      let prefix = "\(file.path):\(number)"

      return [ReviewRow(id: prefix, part: .hunk(hunk.header))]
        + hunk.lines.filter { $0.kind != .note }.map { line in
          defer { index += 1 }

          return ReviewRow(id: "\(prefix):\(index)", part: .line(line, index: index))
        }
    }

    rowsCache[file.path] = built

    return built
  }

  func splitRows(_ file: PatchFile) -> [SplitRow<ReviewRow>] {
    if let cached = splitCache[file.path] { return cached }

    let built = SplitRow.rows(rows(file))

    splitCache[file.path] = built

    return built
  }

  func wordDiffs(_ file: PatchFile) -> [String: Range<Int>] {
    if let cached = wordCache[file.path] { return cached }

    let built = WordDiff.ranges(splitRows(file))

    wordCache[file.path] = built

    return built
  }

  func color(_ file: PatchFile, client: VisorClient?) async {
    let shown = colors[file.path]?.theme

    guard shown == nil || shown != ThemeStore.shared.theme.syntax, !file.hunks.isEmpty else { return }

    let text = file.hunks.flatMap { $0.lines.filter { $0.kind != .note }.map(\.text) }.joined(separator: "\n")

    if let highlight = await Highlighter.highlight(.init(text: text, path: file.path), client: client) {
      colors[file.path] = highlight
    }
  }
}

struct ReviewRow: DiffRow {
  let id: String
  let part: DiffPart
}
