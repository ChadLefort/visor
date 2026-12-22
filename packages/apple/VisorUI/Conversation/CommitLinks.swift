import SwiftUI
import VisorKit

@Observable
final class CommitLinks {
  nonisolated static let scheme = "visor-commit"

  let git: GitModel
  private(set) var ids: [String: String] = [:]
  private var commits: [String: GitCommitRef] = [:]
  private var asked = Set<String>()
  private var read = Set<String>()
  private var hashes = Set<String>()
  #if os(macOS)
    private var files = Set<String>()
    private var asksForFiles = false
    private var treeRead: Date?
  #endif

  init(key: String) { git = GitModel(target: .conversation(key)) }

  func read(_ messages: [Message]) async {
    let fresh = messages.filter { $0.toolName == nil && !read.contains($0.id) }

    guard !fresh.isEmpty else { return }

    let texts = fresh.map(\.text)

    hashes.formUnion(await Self.mentions(in: texts, CommitMentions.candidates))
    #if os(macOS)
      let named = Set(await Self.mentions(in: texts, FileReference.candidates)).filter { ids[$0] == nil }

      files.formUnion(named)
      asksForFiles = asksForFiles || !named.isEmpty
    #endif
    read.formUnion(fresh.map(\.id))
  }

  func resolveCommits(_ queries: QueryStore) async {
    guard let client = queries.client else { return }

    let fresh = hashes.subtracting(asked)
    let target = git.target
    let known = fresh.filter { queries[GitService.commit(target, $0)].value != nil }
    let missing = Array(fresh.subtracting(known))
    let limit = CommitMentions.resolveLimit

    asked.formUnion(known)
    show(Dictionary(uniqueKeysWithValues: known.map { ($0, queries[GitService.commit(target, $0)].value ?? nil) }))

    for start in stride(from: 0, to: missing.count, by: limit) {
      let batch = Array(missing[start..<min(start + limit, missing.count)])

      guard let answer = try? await client.gitResolve(target, batch) else { continue }

      asked.formUnion(batch)

      for hash in batch { queries.set(GitService.commit(target, hash), answer.commits[hash]) }

      show(answer.commits.mapValues(Optional.some))
    }
  }

  #if os(macOS)
    func resolveFiles(in directory: String, _ queries: QueryStore) async {
      guard !files.isEmpty else { return }

      let tree = queries[CodeService.tree(directory)]

      await tree.load()

      guard let listed = tree.value?.files, asksForFiles || tree.updated != treeRead else { return }

      asksForFiles = false
      treeRead = tree.updated

      let named = await FileReference.resolve(Array(files), in: directory, files: listed)
      let found = named.compactMapValues { $0.url?.absoluteString }

      files.subtract(found.keys)

      if !found.isEmpty { ids.merge(found) { $1 } }
    }
  #endif

  @concurrent
  nonisolated private static func mentions(
    in texts: [String], _ find: @Sendable (String) -> [String]
  ) async -> [String] { texts.flatMap(find) }

  private func show(_ resolved: [String: GitResolvedCommit?]) {
    var found: [String: String] = [:]

    for (hash, named) in resolved {
      if let commit = named?.commit {
        found[hash] = "\(Self.scheme):\(commit.id)"
        commits[commit.id] = commit
      }
    }

    if !found.isEmpty { ids.merge(found) { $1 } }
  }

  func commit(_ url: URL) -> GitCommitRef? {
    guard url.scheme == Self.scheme else { return nil }

    return commits[String(url.absoluteString.dropFirst(Self.scheme.count + 1))]
  }
}
