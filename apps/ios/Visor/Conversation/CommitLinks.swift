import SwiftUI
import VisorKit

extension EnvironmentValues {
  /// Commit ids the conversation's messages name, each with the whole id of the commit it names.
  @Entry var commitLinks: [String: String] = [:]
}

/// Which of a conversation's commit ids name a commit in its checkout, asked once per id and up to
/// 50 at a time, and the commit a tapped id opens.
@Observable
final class CommitLinks {
  static let scheme = "visor-commit"

  /// The conversation's Git, which a commit opened from a message asks Visor through.
  let git: GitModel
  private(set) var ids: [String: String] = [:]
  private var commits: [String: GitCommitRef] = [:]
  private var asked = Set<String>()

  init(key: String) { git = GitModel(target: .conversation(key)) }

  func resolve(_ texts: [String], _ client: VisorClient?) async {
    guard let client else { return }

    let fresh = texts.flatMap(CommitMentions.candidates).filter { asked.insert($0).inserted }

    for start in stride(from: 0, to: fresh.count, by: 50) {
      let batch = Array(fresh[start..<min(start + 50, fresh.count)])

      guard let answer = try? await client.gitResolve(git.target, batch) else { continue }

      for (hash, named) in answer.commits {
        if let commit = named.commit {
          ids[hash] = commit.id
          commits[commit.id] = commit
        }
      }
    }
  }

  /// The commit a tapped id's link opens, or nil for any other link.
  func commit(_ url: URL) -> GitCommitRef? {
    guard url.scheme == Self.scheme else { return nil }

    return commits[String(url.absoluteString.dropFirst(Self.scheme.count + 1))]
  }
}
