import SwiftUI
import VisorKit

@MainActor
@Observable
final class GitModel {
  let target: GitTarget
  let status = Resource<GitStatus>()
  private var pages: Pages<GitGraphPage>?
  @ObservationIgnored private var statusStore: QueryStore?
  @ObservationIgnored private var rows: (pages: Int, updated: Date?, rows: [GitGraphRow]) = (0, nil, [])
  private(set) var filters: GitHistoryFilters
  private(set) var authors: [GitPerson] = []
  private(set) var matchIndex = 0
  var pending: Pending?
  var undo: Undone?
  var failure: String?
  var asked: String?
  var composingCommit = false
  var commitDraft = "" {
    didSet {
      let capped = Self.capped(commitDraft, maxUTF16: ServerLimits.server.commitMessage)

      if capped != commitDraft { commitDraft = capped }
    }
  }
  private(set) var generatingCommitMessage = false
  var commitMessageError: String?
  private var commitMessageTask: Task<Void, Never>?
  let commitSettings = SettingsStore()
  var opening: Opening?
  var namingBranch = false
  var deletingBranch = false
  private(set) var working = false

  struct Pending: Identifiable {
    enum Reason {
      case preview(GitPreview)
      case agents
    }

    let id = UUID()
    let action: GitAction
    let confirm: String?
    let reason: Reason
  }

  enum Opening: Hashable, Identifiable {
    case file(String, staged: Bool)
    case commit(GitGraphRow)

    var id: Self { self }
  }

  struct Undone: Identifiable, Equatable {
    let id = UUID()
    let message: String
    let entry: String?
  }

  init(target: GitTarget, filters: GitHistoryFilters = .init()) {
    self.target = target
    self.filters = filters
  }

  func refresh(_ queries: QueryStore?) async {
    guard let queries else { return }

    let query = GitService.status(target)

    statusStore = queries
    await status.load(queries.client) { _ in try await queries.fetch(query) }
  }

  func reload(_ queries: QueryStore?) async {
    queries?.invalidate(GitService.status(target).key)
    await refresh(queries)
  }

  var history: [GitGraphRow] {
    guard let pages else { return [] }

    if rows.pages != pages.pages.count || rows.updated != pages.updated {
      rows = (pages.pages.count, pages.updated, pages.pages.flatMap(\.rows))
    }

    return rows.rows
  }

  var lanes: Int { pages?.pages.last?.lanes ?? 0 }
  var overflow: Int? { pages?.pages.lazy.compactMap(\.overflow).last }
  var found: GitGraphSearch? { pages?.pages.first?.search }
  var historyProblem: String? { pages?.problem }
  var historyEnded: Bool { pages?.ended ?? false }

  func watchHistory(_ queries: QueryStore?) async {
    guard let queries else { return }

    let shown = queries[GitService.history(target, filters)]

    pages = shown
    await shown.watch()
  }

  func readHistory(_ queries: QueryStore?) async {
    guard let queries else { return }

    let shown = queries[GitService.history(target, filters)]

    guard shown === pages else {
      pages = shown

      return await shown.load()
    }

    await shown.more()
  }

  func reloadHistory(_ queries: QueryStore?) async {
    guard let queries else { return }

    matchIndex = 0
    pages = queries[GitService.history(target, filters)]
    await pages?.reload()
  }

  var match: GitGraphSearch.Match? {
    found.flatMap { $0.matches.indices.contains(matchIndex) ? $0.matches[matchIndex] : nil }
  }

  func search(_ query: String, _ queries: QueryStore?) async {
    guard query != filters.query else { return }

    filters.query = query
    await reloadHistory(queries)
    await reachMatch(queries)
  }

  func step(by offset: Int, _ queries: QueryStore?) async {
    guard let count = found?.matches.count, count > 0 else { return }

    matchIndex = (matchIndex + offset + count) % count
    await reachMatch(queries)
  }

  private func reachMatch(_ queries: QueryStore?) async {
    while let match, history.count <= match.row, !historyEnded, historyProblem == nil {
      let before = (shown: pages, count: pages?.pages.count, updated: pages?.updated)

      await readHistory(queries)

      let read = pages !== before.shown || pages?.pages.count != before.count || pages?.updated != before.updated

      guard read, !Task.isCancelled else { return }
    }
  }

  func toggle(author: GitPerson, _ queries: QueryStore?) async {
    authors = authors.contains(author) ? authors.filter { $0 != author } : authors + [author]
    filters.authors = authors.map(\.email)
    await reloadHistory(queries)
  }

  func toggle(focus branch: String, _ queries: QueryStore?) async {
    filters.focus = filters.focus.contains(branch) ? filters.focus.filter { $0 != branch } : filters.focus + [branch]
    await reloadHistory(queries)
  }

  func hideOthers(_ hide: Bool, _ queries: QueryStore?) async {
    filters.hideOthers = hide
    await reloadHistory(queries)
  }

  func run(_ action: GitAction, _ client: VisorClient?) async {
    await send(GitActionRequest(action: action), client)
  }

  func ask(_ action: GitAction, _ client: VisorClient?) async {
    guard let client else { return }

    working = true
    defer { working = false }

    do {
      let preview = try await client.gitPreview(target, action)

      pending = Pending(action: action, confirm: preview.confirm, reason: .preview(preview))
    } catch {
      failure = VisorError.reaching(client.host, failed: error)?.message
    }
  }

  func confirm(_ pending: Pending, override: Bool = false, _ client: VisorClient?) async {
    self.pending = nil
    await send(GitActionRequest(action: pending.action, confirm: pending.confirm, override: override), client)
  }

  private func send(_ request: GitActionRequest, _ client: VisorClient?) async {
    guard let client else { return }

    working = true
    defer { working = false }

    do {
      switch try await client.gitRun(target, request) {
      case .done(let message, let entry):
        if request.action.kind == .commit {
          commitDraft = ""
          commitMessageError = nil
        }
        undo = Undone(message: message, entry: entry)
      case .refused(.agentRunning, _):
        pending = Pending(action: request.action, confirm: request.confirm, reason: .agents)
      case .refused(.confirm, _), .refused(.changed, _):
        working = false
        await ask(request.action, client)
      case .refused(.notAllowed, let message), .refused(.unknown, let message), .failed(let message, _):
        failure = message
      case .stopped:
        break
      }
    } catch {
      failure = VisorError.reaching(client.host, failed: error)?.message
    }

    await moved()
  }

  func undo(_ client: VisorClient?) async {
    guard let client, let entry = undo?.entry else { return }

    undo = nil

    do {
      switch try await client.gitUndo(target, entry: entry) {
      case .done: break
      case let result: failure = result.message
      }
    } catch {
      failure = VisorError.reaching(client.host, failed: error)?.message
    }

    await moved()
  }

  func askVisor(_ intent: GitAskIntent, commit: String? = nil, _ client: VisorClient?) async {
    guard let client else { return }

    do {
      asked = try await client.gitAsk(target, intent, commit: commit).key
    } catch {
      failure = VisorError.reaching(client.host, failed: error)?.message
    }
  }

  var commitMessage: String { commitDraft.trimmingCharacters(in: .whitespacesAndNewlines) }

  var canCommit: Bool {
    !(status.value?.staged.isEmpty ?? true) && !working && !generatingCommitMessage && !commitMessage.isEmpty
  }

  private static func capped(_ text: String, maxUTF16 limit: Int) -> String {
    guard text.utf16.count > limit else { return text }

    var index = text.utf16.index(text.utf16.startIndex, offsetBy: limit)

    while index > text.utf16.startIndex, index.samePosition(in: text) == nil {
      index = text.utf16.index(before: index)
    }

    return String(text[..<(index.samePosition(in: text) ?? text.startIndex)])
  }

  func cancelCommitMessageGeneration() {
    commitMessageTask?.cancel()
    commitMessageTask = nil
    generatingCommitMessage = false
  }

  func generateCommitMessage(model: ModelReference? = nil, _ client: VisorClient?) {
    guard let client else { return }

    commitMessageTask?.cancel()
    commitMessageError = nil
    generatingCommitMessage = true

    let target = target
    let task = Task {
      do {
        let generated = try await client.gitCommitMessage(target, model: model)

        guard !Task.isCancelled else { return }

        commitDraft = generated.message
        commitMessageError = nil
      } catch {
        if !Task.isCancelled, let message = VisorError.reaching(client.host, failed: error)?.message {
          commitMessageError = message
        }
      }

      if !Task.isCancelled {
        commitMessageTask = nil
        generatingCommitMessage = false
      }
    }

    commitMessageTask = task
  }

  private func moved() async {
    await reload(statusStore)

    if !history.isEmpty { await pages?.reload() }
  }
}
