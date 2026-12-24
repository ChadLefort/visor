import Observation
import SwiftUI
import VisorKit

@Observable
final class PullFilesModel {
  struct Row {
    enum Content {
      case hunk(String)
      case line(PatchFile.Line, Int)
      case thread(GithubThread)
      case pending(GithubReviewComment)
    }

    let id: String
    let content: Content
  }

  struct Diff {
    let files: [PatchFile]
    let width: CGFloat
  }

  let repository: String
  let number: Int
  let diff = Resource<Diff>()
  let pull = Resource<GithubPullDetail>()
  var folded: Set<String> = []
  var writing: GithubReviewComment?
  private(set) var colors: [String: CodeHighlight] = [:]
  private(set) var viewed: Set<String> = []
  private(set) var resolving: Set<String> = []
  @ObservationIgnored private var confirmed: Set<String> = []
  @ObservationIgnored private var queued: [String: Int] = [:]
  @ObservationIgnored private var marking: Task<Void, Never>?

  init(_ repository: String, _ number: Int) {
    self.repository = repository
    self.number = number
  }

  var files: [PatchFile]? { diff.value?.files }
  var draftKey: String { PullReviewDrafts.key(repository, number) }
  private var threads: [GithubThread] { pull.value?.threads ?? [] }

  func mark(_ path: String, viewed on: Bool, _ app: AppModel) {
    show(path, viewed: on)
    queued[path, default: 0] += 1

    let previous = marking

    marking = Task {
      await previous?.value

      let marked: Void? = await app.attempt(
        "Couldn't mark \(path) \(on ? "viewed" : "not viewed")",
        GitHubService.markViewed(repository, number, path: path, viewed: on))

      if marked != nil { if on { confirmed.insert(path) } else { confirmed.remove(path) } }

      queued[path, default: 1] -= 1

      guard queued[path] == 0 else { return }

      queued[path] = nil

      if marked == nil { show(path, viewed: confirmed.contains(path)) }
    }
  }

  private func show(_ path: String, viewed on: Bool) {
    if on {
      viewed.insert(path)
      folded.insert(path)
    } else {
      viewed.remove(path)
      folded.remove(path)
    }
  }

  func rows(_ file: PatchFile, pending comments: [GithubReviewComment]) -> [Row] {
    var index = 0

    return file.hunks.enumerated().flatMap { number, hunk in
      let prefix = "\(file.path):\(number)"

      return [Row(id: prefix, content: .hunk(hunk.header))]
        + hunk.lines.filter { $0.kind != .note }.flatMap { line in
          let here = threads.filter { $0.sits(on: line, in: file.path) }
          let place = GithubReviewComment.place(of: line)
          let pending = comments.filter {
            $0.path == file.path && $0.side == place?.side && $0.line == place?.line
          }

          defer { index += 1 }

          return [Row(id: "\(prefix):\(index)", content: .line(line, index))]
            + here.map { Row(id: "\(prefix):thread:\($0.id)", content: .thread($0)) }
            + pending.map { Row(id: "\(prefix):pending:\($0.id)", content: .pending($0)) }
        }
    }
  }

  func comment(on line: PatchFile.Line, in file: PatchFile) {
    guard pull.value?.pull.state == .open, let place = GithubReviewComment.place(of: line) else { return }

    writing = GithubReviewComment(path: file.path, side: place.side, line: place.line, body: "")
  }

  func load(_ app: AppModel) async {
    async let detail: Void = showPull(app)

    await loadDiff(app)
    await detail
  }

  func refresh(_ app: AppModel, withDiff: Bool) async {
    await pull.load(app.client) { [repository, number] _ in
      try await app.queries.refreshPull(repository, number)
    }

    if withDiff { await loadDiff(app) }
  }

  func loadDiff(_ app: AppModel) async {
    let queries = app.queries
    async let marks: Void = loadMarks(queries)

    await diff.load(app.client) { [repository, number] _ in
      let files = try await queries.fetch(GitHubService.diff(repository, number))
      let lines = files.flatMap { $0.hunks.flatMap { $0.lines.filter { $0.kind != .note }.map(\.text) } }

      return Diff(files: files, width: CodeLine.width(lines))
    }

    await marks
  }

  private func loadMarks(_ queries: QueryStore) async {
    let marks = GitHubService.viewedFiles(repository, number)
    let held = queries[marks].value ?? []

    if !held.isEmpty { show(held, folding: held) }

    if let seen = try? await queries.fetch(marks) { show(seen, folding: seen.subtracting(held)) }
  }

  private func show(_ seen: Set<String>, folding: Set<String>) {
    viewed = seen
    confirmed = seen
    folded.formUnion(folding)
  }

  func showPull(_ app: AppModel) async {
    await pull.load(app.client) { [repository, number] _ in
      try await app.queries.fetch(GitHubService.pull(repository, number))
    }
  }

  func loadPull(_ app: AppModel) async {
    app.queries.invalidate(GitHubService.pull(repository, number).key)
    await showPull(app)
  }

  func resolve(_ thread: GithubThread, resolved: Bool, _ app: AppModel) async {
    resolving.insert(thread.id)

    defer { resolving.remove(thread.id) }

    let changed: Void? = await app.attempt(
      resolved ? "Couldn't resolve the thread" : "Couldn't unresolve the thread",
      GitHubService.resolve(repository, number, thread: thread.id, resolved: resolved))

    if changed != nil { await loadPull(app) }
  }

  func reply(to thread: GithubThread, _ body: String, _ app: AppModel) async -> Bool {
    let sent: Void? = await app.attempt(
      "Couldn't reply", GitHubService.reply(repository, number, thread: thread.id, body: body))

    if sent != nil { await loadPull(app) }

    return sent != nil
  }

  func color(_ file: PatchFile, _ app: AppModel) async {
    let shown = colors[file.path]?.theme

    guard shown == nil || shown != ThemeStore.shared.theme.syntax, !file.hunks.isEmpty else { return }

    let text = file.hunks.flatMap { $0.lines.filter { $0.kind != .note }.map(\.text) }.joined(separator: "\n")

    if let highlight = await Highlighter.highlight(.init(text: text, path: file.path), client: app.client) {
      colors[file.path] = highlight
    }
  }
}
