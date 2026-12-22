import Observation
import SwiftUI
import VisorKit

@Observable
final class MacGitCommitModel {
  enum JumpTarget: Equatable {
    case file(String)
    case hunk(String)
  }

  let target: GitTarget
  private(set) var commitID: String
  let commit = Resource<GitCommit>()
  private(set) var files: [PatchFile] = []
  private(set) var binaryFiles: [String] = []
  private(set) var unreadableFiles: [String] = []
  private(set) var loadingPatches = false
  private(set) var patchFailure: String?
  private(set) var colors: [String: CodeHighlight] = [:]
  var folded: Set<String> = []
  var currentFile: String?
  var currentHunk: String?
  var jumpTarget: JumpTarget?

  private var viewedOrder: [String]
  private var viewedSet: Set<String>
  @ObservationIgnored private var rowsCache: [String: [ReviewRow]] = [:]
  @ObservationIgnored private var splitCache: [String: [SplitRow<ReviewRow>]] = [:]
  @ObservationIgnored private var wordCache: [String: [String: Range<Int>]] = [:]

  init(target: GitTarget, commitID: String) {
    self.target = target
    self.commitID = commitID
    let stored = ViewedFiles.read()
    viewedOrder = stored
    viewedSet = Set(stored)
  }

  func load(_ client: VisorClient?, commitID nextID: String? = nil) async {
    if let nextID { commitID = nextID }

    let activeID = commitID
    let target = target

    files = []
    binaryFiles = []
    unreadableFiles = []
    patchFailure = nil
    rowsCache = [:]
    splitCache = [:]
    wordCache = [:]
    colors = [:]
    folded = []
    currentFile = nil
    currentHunk = nil

    await commit.load(client) { try await $0.gitCommit(target, id: activeID) }

    guard let client, let loaded = commit.value else { return }

    loadingPatches = true
    defer { loadingPatches = false }

    var diffsByPath: [String: GitFileDiff] = [:]
    var failed: [String] = []

    await withTaskGroup(of: (String, Result<GitFileDiff, Error>).self) { group in
      for file in loaded.files {
        group.addTask {
          do {
            return (file.path, .success(try await client.gitCommitFile(target, id: activeID, path: file.path)))
          } catch {
            return (file.path, .failure(error))
          }
        }
      }

      for await (path, result) in group {
        switch result {
        case .success(let diff): diffsByPath[path] = diff
        case .failure: failed.append(path)
        }
      }
    }

    guard commitID == activeID else { return }

    var parsed: [PatchFile] = []
    var binaries: [String] = []

    for entry in loaded.files {
      guard let diff = diffsByPath[entry.path] else { continue }

      if diff.binary {
        binaries.append(entry.path)
        continue
      }

      let patchFiles = PatchFile.parse(diff.patch)

      if patchFiles.isEmpty {
        var placeholder = PatchFile(path: entry.path)
        placeholder.from = entry.oldPath
        placeholder.change = entry.change
        parsed.append(placeholder)
      } else {
        parsed.append(contentsOf: patchFiles)
      }
    }

    files = parsed
    binaryFiles = binaries
    unreadableFiles = failed.sorted()

    if !failed.isEmpty, parsed.isEmpty {
      patchFailure = "Couldn't read the diff for \(failed.joined(separator: ", "))."
    }

    let first = parsed.first?.path

    folded = Set(
      parsed.filter { file in
        file.path != first && (isViewed(file) || ViewedFiles.isTestFile(file.path))
      }.map(\.path))
    currentFile = first
  }

  var viewedCount: Int { files.count(where: isViewed) }

  func isViewed(_ file: PatchFile) -> Bool {
    viewedSet.contains(ViewedFiles.fingerprint(file))
  }

  func mark(_ file: PatchFile, viewed on: Bool) {
    let mark = ViewedFiles.fingerprint(file)

    DeskMotion.panel {
      if on {
        if viewedSet.insert(mark).inserted { viewedOrder.append(mark) }
        folded.insert(file.path)
      } else {
        viewedSet.remove(mark)
        viewedOrder.removeAll { $0 == mark }
        folded.remove(file.path)
      }
    }

    ViewedFiles.save(viewedOrder)
  }

  func toggleFold(_ file: PatchFile) {
    DeskMotion.panel {
      if folded.remove(file.path) == nil { folded.insert(file.path) }
    }
  }

  func jumpToFile(_ path: String) {
    guard files.contains(where: { $0.path == path }) else { return }

    folded.remove(path)
    currentFile = path
    currentHunk = nil
    jumpTarget = .file(path)
  }

  func stepFile(_ offset: Int) {
    guard !files.isEmpty else { return }

    let current =
      currentFile.flatMap { path in files.firstIndex { $0.path == path } }
      ?? (offset > 0 ? -1 : files.count)
    let next = min(max(current + offset, 0), files.count - 1)

    jumpToFile(files[next].path)
  }

  func stepChange(_ offset: Int) {
    let hunks = files.flatMap { file in
      file.hunks.indices.map { (file: file.path, id: "\(file.path):\($0)") }
    }

    guard !hunks.isEmpty else { return }

    let index: Int

    if let currentHunk, let found = hunks.firstIndex(where: { $0.id == currentHunk }) {
      index = found
    } else if let currentFile, let found = hunks.firstIndex(where: { $0.file == currentFile }) {
      index = offset > 0 ? found - 1 : found
    } else {
      index = offset > 0 ? -1 : hunks.count
    }

    let next = min(max(index + offset, 0), hunks.count - 1)
    let target = hunks[next]

    folded.remove(target.file)
    currentFile = target.file
    currentHunk = target.id
    jumpTarget = .hunk(target.id)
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
