import SwiftUI
import VisorKit

/// One checkout's Git as the phone shows it: its status, its history read a page at a time, and the
/// actions asked of it, each previewed first where the server says it loses something.
@MainActor
@Observable
final class GitModel {
  let target: GitTarget
  let status = Resource<GitStatus>()
  private(set) var history: [GitGraphRow] = []
  private(set) var lanes = 0
  /// The lane lines fold into past the cap, for "+N".
  private(set) var overflow: Int?
  private(set) var historyProblem: String?
  private var cursor: String?
  private(set) var historyEnded = false
  /// The page being read, which a change of filters cancels so its answer for the old ones is dropped.
  private var reading: Task<GitGraphPage, any Error>?
  /// What the history searches for and narrows to; changing it reads the history again.
  private(set) var filters: GitHistoryFilters
  /// The authors picked, by name for their chips.
  private(set) var authors: [GitAuthor] = []
  /// What the search found, and which of its matches is current.
  private(set) var found: GitGraphSearch?
  private(set) var matchIndex = 0
  /// An action waiting on the owner: its preview to confirm, or an agent working in the checkout.
  var pending: Pending?
  /// What the last action did, with its undo entry when it moved history, until the toast goes.
  var undo: Undone?
  /// Why the last action didn't happen, for an alert.
  var failure: String?
  /// The conversation Visor was asked to commit or resolve in, to open.
  var asked: String?
  /// The commit message field, the new branch's name and the branches to delete, while open.
  var composingCommit = false
  /// A file's diff or a commit, opened full screen.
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
    /// The preview's token, which a run past a working agent still needs.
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
    /// The undo entry, when the action moved history.
    let entry: String?
  }

  init(target: GitTarget, filters: GitHistoryFilters = .init()) {
    self.target = target
    self.filters = filters
  }

  func refresh(_ client: VisorClient?) async {
    await status.load(client) { [target] in try await $0.gitStatus(target) }
  }

  /// Reads the next page of history, the first when nothing's read; a graph whose cursor the server
  /// no longer knows starts again. A read already under way is waited for rather than repeated.
  func readHistory(_ client: VisorClient?) async {
    guard let client, !historyEnded else { return }

    if let reading {
      _ = try? await reading.value
      return
    }

    let (filters, cursor) = (filters, cursor)
    let task = Task { [target] in try await client.gitGraph(target, filters: filters, cursor: cursor) }

    reading = task
    defer { if reading == task { reading = nil } }

    do {
      let page = try await task.value

      guard !task.isCancelled else { return }

      if cursor == nil { found = page.search }

      history += page.rows
      lanes = page.lanes
      overflow = page.overflow ?? overflow
      self.cursor = page.cursor
      historyEnded = page.cursor == nil
      historyProblem = nil
    } catch let error as VisorError where error.status == 409 && cursor != nil && !task.isCancelled {
      reading = nil
      await reloadHistory(client)
    } catch {
      if !task.isCancelled { historyProblem = VisorError.reaching(client.host, failed: error)?.message }
    }
  }

  private func restartHistory() {
    reading?.cancel()
    reading = nil
    history = []
    found = nil
    matchIndex = 0
    overflow = nil
    cursor = nil
    historyEnded = false
  }

  func reloadHistory(_ client: VisorClient?) async {
    restartHistory()
    await readHistory(client)
  }

  /// The search's current match, once a search found any.
  var match: GitGraphSearch.Match? {
    found.flatMap { $0.matches.indices.contains(matchIndex) ? $0.matches[matchIndex] : nil }
  }

  /// Searches the history by SHA, message or author, or stops searching for an empty one.
  func search(_ query: String, _ client: VisorClient?) async {
    guard query != filters.query else { return }

    filters.query = query
    await reloadHistory(client)
    await reachMatch(client)
  }

  /// Moves to the next match, or back, reading pages until its row has come.
  func step(by offset: Int, _ client: VisorClient?) async {
    guard let count = found?.matches.count, count > 0 else { return }

    matchIndex = (matchIndex + offset + count) % count
    await reachMatch(client)
  }

  private func reachMatch(_ client: VisorClient?) async {
    while let match, history.count <= match.row, !historyEnded, historyProblem == nil {
      await readHistory(client)
    }
  }

  /// Picks or drops an author to show.
  func toggle(author: GitAuthor, _ client: VisorClient?) async {
    authors = authors.contains(author) ? authors.filter { $0 != author } : authors + [author]
    filters.authors = authors.map(\.email)
    await reloadHistory(client)
  }

  /// Focuses on a branch, or lets it go.
  func toggle(focus branch: String, _ client: VisorClient?) async {
    filters.focus = filters.focus.contains(branch) ? filters.focus.filter { $0 != branch } : filters.focus + [branch]
    await reloadHistory(client)
  }

  /// Leaves the rest out, or only fades it.
  func hideOthers(_ hide: Bool, _ client: VisorClient?) async {
    filters.hideOthers = hide
    await reloadHistory(client)
  }

  /// Runs an action that loses nothing, like staging or a commit.
  func run(_ action: GitAction, _ client: VisorClient?) async {
    await send(GitActionRequest(action: action), client)
  }

  /// Previews an action for the owner to confirm.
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

  /// Runs what the owner confirmed, past a working agent when `override`.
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
        undo = Undone(message: message, entry: entry)
      case .refused("agent-running", _):
        pending = Pending(action: request.action, confirm: request.confirm, reason: .agents)
      case .refused("confirm", _), .refused("changed", _):
        // The checkout moved since its preview, or it needs one: preview it afresh.
        working = false
        await ask(request.action, client)
      case .refused(_, let message), .failed(let message, _):
        failure = message
      case .stopped:
        // The status shows the operation and its conflicts.
        break
      }
    } catch {
      failure = VisorError.reaching(client.host, failed: error)?.message
    }

    await moved(client)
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

    await moved(client)
  }

  /// Asks Visor to commit, to resolve the conflicts or to explain `commit`, and opens the
  /// conversation it asked.
  func askVisor(_ intent: GitAskIntent, commit: String? = nil, _ client: VisorClient?) async {
    guard let client else { return }

    do {
      asked = try await client.gitAsk(target, intent, commit: commit).key
    } catch {
      failure = VisorError.reaching(client.host, failed: error)?.message
    }
  }

  private func moved(_ client: VisorClient) async {
    await refresh(client)

    if !history.isEmpty { await reloadHistory(client) }
  }
}
