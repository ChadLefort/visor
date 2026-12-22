import SwiftUI
import VisorKit

@Observable
final class CommitLinks {
  nonisolated static let scheme = "visor-commit"

  let git: GitModel
  private(set) var ids: [String: String] = [:]
  private var commits: [String: GitCommitRef] = [:]
  private var asked = Set<String>()

  init(key: String) { git = GitModel(target: .conversation(key)) }

  func resolve(_ texts: [String], _ queries: QueryStore?) async {
    guard let queries, let client = queries.client else { return }

    let named = await Self.mentions(in: texts, CommitMentions.candidates)
    var seen = asked
    let fresh = named.filter { seen.insert($0).inserted }
    let target = git.target
    let known = fresh.filter { queries[GitService.commit(target, $0)].value != nil }
    let missing = fresh.filter { !known.contains($0) }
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
    func resolveFiles(_ texts: [String], in directory: String, _ queries: QueryStore?) async {
      let fresh = Set(await Self.mentions(in: texts, FileReference.candidates)).filter { ids[$0] == nil }

      guard let queries, !fresh.isEmpty else { return }

      let tree = queries[CodeService.tree(directory)]

      await tree.load()

      let named = await FileReference.resolve(Array(fresh), in: directory, files: tree.value?.files ?? [])
      let found = named.compactMapValues { $0.url?.absoluteString }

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
