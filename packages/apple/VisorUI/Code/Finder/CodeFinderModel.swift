import Foundation
import SwiftUI
import VisorKit

@Observable @MainActor
final class CodeFinderModel {
  struct Preview {
    let path: String
    let line: Int?
    let lines: [AttributedString]
    let unavailable: String?
    let loading: Bool
  }

  var query = ""
  var picked: String?
  var chosenDirectory: CodeDirectory?
  private(set) var rows: [FinderRow] = []
  private(set) var total: Int?
  private(set) var error: String?
  private(set) var stoppedEarly = false
  private(set) var searching = false
  private(set) var preview: Preview?
  private(set) var scrollLine = 1
  private(set) var scrollTick = 0

  @ObservationIgnored private var indexById: [String: Int] = [:]
  @ObservationIgnored private var searchTask: Task<Void, Never>?
  @ObservationIgnored private var previewTask: Task<Void, Never>?
  @ObservationIgnored private var fileCache: [String: CodeFile] = [:]
  @ObservationIgnored private var fileOrder: [String] = []
  @ObservationIgnored private var previewKey: String?

  private static let fileCacheLimit = 64
  private static let previewFontSize: CGFloat = 12.5

  var active: FinderRow? {
    if let picked, let index = indexById[picked], rows.indices.contains(index) {
      return rows[index]
    }

    return rows.first
  }

  func countText(picker: CodeFinderState.PickerKind) -> String {
    if picker == .files, let total {
      return "\(rows.count) / \(total)"
    }

    return "\(rows.count)"
  }

  func emptyText(picker: CodeFinderState.PickerKind, hasDirectory: Bool) -> String {
    if !hasDirectory || searching { return "Searching..." }

    if picker == .grep, query.trimmingCharacters(in: .whitespaces).isEmpty {
      return "Type to search file contents."
    }

    if picker == .grep, stoppedEarly {
      return "Stopped early, narrow the search."
    }

    return "No matches."
  }

  func step(by delta: Int) {
    guard !rows.isEmpty else { return }

    let currentIndex = active.flatMap { indexById[$0.id] } ?? 0
    let nextIndex = min(max(currentIndex + delta, 0), rows.count - 1)

    picked = rows[nextIndex].id
  }

  func jumpFirst(count: Int?) {
    guard !rows.isEmpty else { return }

    let index = min(max((count ?? 1) - 1, 0), rows.count - 1)

    picked = rows[index].id
  }

  func jumpLast(count: Int?) {
    guard !rows.isEmpty else { return }

    let index = count.map { min(max($0 - 1, 0), rows.count - 1) } ?? (rows.count - 1)

    picked = rows[index].id
  }

  func scrollPreview(by lines: Int) {
    guard let preview, !preview.lines.isEmpty else { return }

    scrollLine = min(max(scrollLine + lines, 1), preview.lines.count)
    scrollTick += 1
  }

  func search(
    client: VisorClient?, directory: CodeDirectory?, picker: CodeFinderState.PickerKind,
    grep: CodeFinderState.GrepKind, options: CodeGrepOptions
  ) {
    searchTask?.cancel()

    guard let client, let directory else {
      apply(rows: [], total: nil, error: nil, stoppedEarly: false)
      searching = false
      return
    }

    let trimmed = query.trimmingCharacters(in: .whitespaces)

    if picker == .grep, trimmed.isEmpty {
      apply(rows: [], total: nil, error: nil, stoppedEarly: false)
      searching = false
      return
    }

    let mode: CodeSearchMode = picker == .files ? .files : grep.searchMode
    let delayMs: UInt64 = picker == .files ? (trimmed.isEmpty ? 0 : 15) : 45
    let queryValue = query

    searching = true

    searchTask = Task {
      if delayMs > 0 {
        do { try await Task.sleep(for: .milliseconds(delayMs)) } catch { return }
      }

      do {
        let result = try await client.codeSearch(in: directory.path, mode: mode, query: queryValue, options: options)

        guard !Task.isCancelled else { return }

        let nextRows = FinderRow.from(result)

        switch result {
        case .files(_, let totalCount, _):
          apply(rows: nextRows, total: totalCount, error: nil, stoppedEarly: false)
        case .grep(let lines, let regexError, let stopped):
          let banner: String? =
            if regexError != nil {
              "Invalid regex, so it was searched as plain text."
            } else if stopped, !lines.isEmpty {
              "Stopped early, so there may be more matches."
            } else {
              nil
            }

          apply(rows: nextRows, total: nil, error: banner, stoppedEarly: stopped)
        }

        searching = false
      } catch {
        guard !Task.isCancelled else { return }

        self.error = error.localizedDescription
        searching = false
      }
    }
  }

  func updatePreview(for row: FinderRow?, in directory: CodeDirectory?, client: VisorClient?) {
    previewTask?.cancel()

    guard let row, let directory, let client else {
      preview = nil
      previewKey = nil
      return
    }

    let cacheKey = "\(directory.path)\0\(row.path)"
    let targetLine = row.line

    if previewKey == cacheKey, let existing = preview, !existing.loading {
      preview = Preview(
        path: existing.path, line: targetLine, lines: existing.lines, unavailable: existing.unavailable, loading: false)
      scrollLine = targetLine ?? 1
      scrollTick += 1
      return
    }

    previewKey = cacheKey

    if let cachedFile = fileCache[cacheKey] {
      showCachedFile(cachedFile, path: row.path, line: targetLine, client: client)
      return
    }

    preview = Preview(path: row.path, line: targetLine, lines: [], unavailable: nil, loading: true)

    previewTask = Task {
      do {
        let file = try await client.codeFile(row.path, in: directory.path)

        guard !Task.isCancelled else { return }

        rememberFile(file, for: cacheKey)
        await renderFile(file, path: row.path, line: targetLine, client: client)
      } catch {
        guard !Task.isCancelled else { return }

        preview = Preview(
          path: row.path, line: targetLine, lines: [], unavailable: error.localizedDescription, loading: false)
      }
    }
  }

  private func showCachedFile(_ file: CodeFile, path: String, line: Int?, client: VisorClient) {
    if let text = file.text {
      let request = CodeHighlight.Request(text: text, path: path)

      if let colored = Highlighter.cachedColored(request, client: client, fontSize: Self.previewFontSize) {
        preview = Preview(path: path, line: line, lines: colored.lines, unavailable: nil, loading: false)
        scrollLine = line ?? 1
        scrollTick += 1
        return
      }
    }

    previewTask = Task { await renderFile(file, path: path, line: line, client: client) }
  }

  private func renderFile(_ file: CodeFile, path: String, line: Int?, client: VisorClient) async {
    if let unavailable = file.unavailable {
      preview = Preview(path: path, line: line, lines: [], unavailable: unavailable, loading: false)
      return
    }

    guard let text = file.text else {
      preview = Preview(path: path, line: line, lines: [], unavailable: "No preview available.", loading: false)
      return
    }

    let request = CodeHighlight.Request(text: text, path: path)

    if let cached = Highlighter.cachedColored(request, client: client, fontSize: Self.previewFontSize) {
      preview = Preview(path: path, line: line, lines: cached.lines, unavailable: nil, loading: false)
      scrollLine = line ?? 1
      scrollTick += 1
      return
    }

    let plainLines = text.split(separator: "\n", omittingEmptySubsequences: false).map { AttributedString($0) }

    preview = Preview(path: path, line: line, lines: plainLines, unavailable: nil, loading: false)
    scrollLine = line ?? 1
    scrollTick += 1

    if let colored = await Highlighter.colored(request, client: client, fontSize: Self.previewFontSize),
      !Task.isCancelled
    {
      preview = Preview(path: path, line: line, lines: colored.lines, unavailable: nil, loading: false)
    }
  }

  private func rememberFile(_ file: CodeFile, for key: String) {
    fileCache[key] = file

    if let existing = fileOrder.firstIndex(of: key) { fileOrder.remove(at: existing) }

    fileOrder.append(key)

    while fileOrder.count > Self.fileCacheLimit {
      let oldest = fileOrder.removeFirst()

      fileCache.removeValue(forKey: oldest)
    }
  }

  private func apply(rows: [FinderRow], total: Int?, error: String?, stoppedEarly: Bool) {
    var index: [String: Int] = [:]

    index.reserveCapacity(rows.count)

    for (offset, row) in rows.enumerated() {
      index[row.id] = offset
    }

    self.rows = rows
    self.total = total
    self.error = error
    self.stoppedEarly = stoppedEarly
    indexById = index

    if let picked, indexById[picked] == nil {
      self.picked = nil
    }
  }
}
