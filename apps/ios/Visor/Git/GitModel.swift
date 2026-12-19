import SwiftUI
import VisorKit

@MainActor
@Observable
final class GitModel {
  let target: GitTarget
  let status = Resource<GitStatus>()
  private(set) var history: [GitGraphRow] = []
  private(set) var lanes = 0
  private(set) var overflow: Int?
  private(set) var historyProblem: String?
  private var cursor: String?
  private(set) var historyEnded = false
  private var reading: Task<GitGraphPage, any Error>?
  private(set) var filters: GitHistoryFilters
  private(set) var authors: [GitPerson] = []
  private(set) var found: GitGraphSearch?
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

  func refresh(_ client: VisorClient?) async {
    await status.load(client) { [target] in try await $0.gitStatus(target) }
  }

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

  var match: GitGraphSearch.Match? {
    found.flatMap { $0.matches.indices.contains(matchIndex) ? $0.matches[matchIndex] : nil }
  }

  func search(_ query: String, _ client: VisorClient?) async {
    guard query != filters.query else { return }

    filters.query = query
    await reloadHistory(client)
    await reachMatch(client)
  }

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

  func toggle(author: GitPerson, _ client: VisorClient?) async {
    authors = authors.contains(author) ? authors.filter { $0 != author } : authors + [author]
    filters.authors = authors.map(\.email)
    await reloadHistory(client)
  }

  func toggle(focus branch: String, _ client: VisorClient?) async {
    filters.focus = filters.focus.contains(branch) ? filters.focus.filter { $0 != branch } : filters.focus + [branch]
    await reloadHistory(client)
  }

  func hideOthers(_ hide: Bool, _ client: VisorClient?) async {
    filters.hideOthers = hide
    await reloadHistory(client)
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

  private func moved(_ client: VisorClient) async {
    await refresh(client)

    if !history.isEmpty { await reloadHistory(client) }
  }
}
