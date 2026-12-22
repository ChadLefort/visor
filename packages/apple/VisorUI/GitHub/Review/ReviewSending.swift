import Foundation
import VisorKit

enum ReviewSending {
  case sent
  case failed(String?)
  case offline
}

extension AppModel {
  func review(
    _ repository: String, _ number: Int, event: GithubReviewEvent, head: String, body: String
  ) async
    -> ReviewSending
  {
    guard let client else { return .offline }

    let key = PullReviewDrafts.key(repository, number)
    let sent = reviewDrafts.comments(key)

    do {
      try await queries.mutate(
        GitHubService.review(
          repository, number, event: event, head: reviewDrafts.head(key) ?? head,
          body: body.trimmingCharacters(in: .whitespacesAndNewlines), comments: sent))
    } catch {
      return .failed(VisorError.reaching(client.host, failed: error)?.message)
    }

    reviewDrafts.remove(Set(sent.map(\.id)), from: key)

    return .sent
  }
}
