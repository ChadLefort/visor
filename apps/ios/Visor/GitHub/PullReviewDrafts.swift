import Foundation
import Observation
import VisorKit

@Observable
final class PullReviewDrafts {
  private var drafts: [String: [GithubReviewComment]] = [:]

  static func key(_ repository: String, _ number: Int) -> String { "\(repository)#\(number)" }

  func comments(_ pull: String) -> [GithubReviewComment] { drafts[pull] ?? [] }

  func save(_ comment: GithubReviewComment, on pull: String) {
    var comments = drafts[pull] ?? []

    if let index = comments.firstIndex(where: { $0.id == comment.id }) {
      comments[index] = comment
    } else {
      comments.append(comment)
    }

    drafts[pull] = comments
  }

  func remove(_ ids: Set<UUID>, from pull: String) {
    let left = comments(pull).filter { !ids.contains($0.id) }

    drafts[pull] = left.isEmpty ? nil : left
  }

  func forget() { drafts = [:] }
}
