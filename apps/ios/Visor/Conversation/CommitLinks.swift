import SwiftUI
import VisorKit

extension EnvironmentValues {
  @Entry var commitLinks: [String: String] = [:]
}

/// Which of a conversation's commit ids name a commit in its checkout, asked once per id and up to
/// 50 at a time, and the commit a tapped id opens.
@Observable
final class CommitLinks {
  static let scheme = "visor-commit"

  let git: GitModel
  private(set) var ids: [String: String] = [:]
  private var commits: [String: GitCommitRef] = [:]
  private var asked = Set<String>()

  init(key: String) { git = GitModel(target: .conversation(key)) }

  func resolve(_ texts: [String], _ client: VisorClient?) async {
    guard let client else { return }

    var seen = asked
    let fresh = texts.flatMap(CommitMentions.candidates).filter { seen.insert($0).inserted }
    let limit = CommitMentions.resolveLimit

    for start in stride(from: 0, to: fresh.count, by: limit) {
      let batch = Array(fresh[start..<min(start + limit, fresh.count)])

      guard let answer = try? await client.gitResolve(git.target, batch) else { continue }

      asked.formUnion(batch)

      for (hash, named) in answer.commits {
        if let commit = named.commit {
          ids[hash] = commit.id
          commits[commit.id] = commit
        }
      }
    }
  }

  func commit(_ url: URL) -> GitCommitRef? {
    guard url.scheme == Self.scheme else { return nil }

    return commits[String(url.absoluteString.dropFirst(Self.scheme.count + 1))]
  }
}
