import Foundation
import Observation
import VisorKit

@Observable
final class PullReviewDrafts {
  private struct Draft {
    // oxlint-disable-next-line visor/comments
    // The commit the first comment was written against, so a push while drafting can't move the review.
    let head: String?
    var comments: [GithubReviewComment]
  }

  private var drafts: [String: Draft] = [:]

  static func key(_ repository: String, _ number: Int) -> String { "\(repository)#\(number)" }

  func comments(_ pull: String) -> [GithubReviewComment] { drafts[pull]?.comments ?? [] }

  func head(_ pull: String) -> String? { drafts[pull]?.head }

  func save(_ comment: GithubReviewComment, on pull: String, head: String?) {
    var draft = drafts[pull] ?? Draft(head: head, comments: [])

    if let index = draft.comments.firstIndex(where: { $0.id == comment.id }) {
      draft.comments[index] = comment
    } else {
      draft.comments.append(comment)
    }

    drafts[pull] = draft
  }

  func remove(_ ids: Set<UUID>, from pull: String) {
    guard var draft = drafts[pull] else { return }

    draft.comments.removeAll { ids.contains($0.id) }
    drafts[pull] = draft.comments.isEmpty ? nil : draft
  }

  func forget() { drafts = [:] }
}
