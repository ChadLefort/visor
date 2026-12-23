import Foundation
import VisorKit

final class CodeTreeCache {
  struct Read {
    let raw: CodeTree
    let tree: FileTree
    let status: GitStatus?
    let at: ContinuousClock.Instant
  }

  private static let freshWindow: Duration = .seconds(5)

  private var reads: [String: Read] = [:]
  private var refreshing: [String: Task<Void, Never>] = [:]
  private var trees: [String: Task<CodeTree, any Error>] = [:]
  private var statuses: [String: Task<GitStatus?, Never>] = [:]

  subscript(path: String) -> Read? { reads[path] }

  func isFresh(_ path: String) -> Bool {
    guard let read = reads[path] else { return false }

    return read.at.duration(to: ContinuousClock.now) < Self.freshWindow
  }

  func reset() {
    for task in refreshing.values { task.cancel() }
    for task in trees.values { task.cancel() }
    for task in statuses.values { task.cancel() }
    reads = [:]
    refreshing = [:]
    trees = [:]
    statuses = [:]
  }

  func prefetch(_ path: String, client: VisorClient) {
    if trees[path] == nil {
      // oxlint-disable-next-line visor/comments -- detached so HTTP starts while WKWebView.init occupies the main actor
      trees[path] = Task.detached { try await CodeService.tree(path).run(on: client) }
    }

    if statuses[path] == nil {
      statuses[path] = Task.detached { try? await client.gitStatus(.directory(path)) }
    }
  }

  func tree(_ path: String, client: VisorClient) async throws -> CodeTree {
    if let pending = trees.removeValue(forKey: path) {
      return try await pending.value
    }

    return try await CodeService.tree(path).run(on: client)
  }

  func status(_ path: String, client: VisorClient) async -> GitStatus? {
    if let pending = statuses.removeValue(forKey: path) {
      return await pending.value
    }

    return try? await client.gitStatus(.directory(path))
  }

  func keep(_ path: String, raw: CodeTree, tree: FileTree, status: GitStatus?) {
    reads[path] = Read(raw: raw, tree: tree, status: status ?? reads[path]?.status, at: ContinuousClock.now)
  }

  func once(_ path: String, _ refresh: @escaping () async -> Void) async {
    if let running = refreshing[path] {
      await running.value

      return
    }

    await freshly(path, refresh)
  }

  func freshly(_ path: String, _ refresh: @escaping () async -> Void) async {
    while let running = refreshing[path] { await running.value }

    let task = Task { await refresh() }

    refreshing[path] = task
    await task.value

    if refreshing[path] == task { refreshing.removeValue(forKey: path) }
  }
}
