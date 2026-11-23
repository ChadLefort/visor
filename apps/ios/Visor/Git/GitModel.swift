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
  private var readingHistory = false
  /// An action waiting on the owner: its preview to confirm, or an agent working in the checkout.
  var pending: Pending?
  /// The last action that moved history, until the toast goes.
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
    let reason: Reason
    var confirm: String? {
      if case .preview(let preview) = reason { return preview.confirm }

      return nil
    }
  }

  enum Opening: Hashable, Identifiable {
    case file(String, staged: Bool)
    case commit(GitGraphRow)

    var id: Self { self }
  }

  struct Undone: Identifiable, Equatable {
    let id: String
    let message: String
  }

  init(target: GitTarget) { self.target = target }

  func refresh(_ client: VisorClient?) async {
    await status.load(client) { [target] in try await $0.gitStatus(target) }
  }

  /// Reads the next page of history, the first when nothing's read; a graph whose cursor the server
  /// no longer knows starts again.
  func readHistory(_ client: VisorClient?) async {
    guard let client, !readingHistory, !historyEnded else { return }

    readingHistory = true
    defer { readingHistory = false }

    do {
      let page = try await client.gitGraph(target, cursor: cursor)

      history += page.rows
      lanes = page.lanes
      overflow = page.overflow ?? overflow
      cursor = page.cursor
      historyEnded = page.cursor == nil
      historyProblem = nil
    } catch let error as VisorError where error.status == 409 && cursor != nil {
      readingHistory = false
      await reloadHistory(client)
    } catch {
      historyProblem = VisorError.reaching(client.host, failed: error)?.message
    }
  }

  private func restartHistory() {
    history = []
    overflow = nil
    cursor = nil
    historyEnded = false
  }

  func reloadHistory(_ client: VisorClient?) async {
    restartHistory()
    await readHistory(client)
  }

  /// Runs an action that loses nothing, like staging or a commit.
  func run(_ action: GitAction, _ client: VisorClient?) async {
    await send(GitActionRequest(action: action), client)
  }

  /// Previews an action, then runs it at once when it loses nothing and stops nowhere, or asks first.
  func ask(_ action: GitAction, _ client: VisorClient?) async {
    guard let client else { return }

    working = true
    defer { working = false }

    do {
      let preview = try await client.gitPreview(target, action)

      if preview.refused == nil, preview.confirm == nil, preview.lost.isEmpty, preview.conflicts?.isEmpty ?? true,
        preview.alternatives.isEmpty
      {
        await send(GitActionRequest(action: action), client)
      } else {
        pending = Pending(action: action, reason: .preview(preview))
      }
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
      handle(try await client.gitRun(target, request), of: request)
    } catch {
      failure = VisorError.reaching(client.host, failed: error)?.message
    }

    await moved(client)
  }

  private func handle(_ result: GitActionResult, of request: GitActionRequest) {
    switch result {
    case .done(let message, let entry):
      undo = entry.map { Undone(id: $0, message: message) }
    case .refused("agent-running", _):
      pending = Pending(action: request.action, reason: .agents)
    case .refused(_, let message), .failed(let message, _):
      failure = message
    case .stopped:
      // The status shows the operation and its conflicts.
      break
    }
  }

  func undo(_ client: VisorClient?) async {
    guard let client, let entry = undo else { return }

    undo = nil

    do {
      switch try await client.gitUndo(target, entry: entry.id) {
      case .done: break
      case let result: failure = result.message
      }
    } catch {
      failure = VisorError.reaching(client.host, failed: error)?.message
    }

    await moved(client)
  }

  /// Asks Visor to commit or to resolve the conflicts, and opens the conversation it asked.
  func askVisor(_ intent: GitAskIntent, _ client: VisorClient?) async {
    guard let client else { return }

    do {
      asked = try await client.gitAsk(target, intent).key
    } catch {
      failure = VisorError.reaching(client.host, failed: error)?.message
    }
  }

  private func moved(_ client: VisorClient) async {
    await refresh(client)

    if !history.isEmpty { await reloadHistory(client) }
  }
}
