import SwiftUI
import VisorKit

struct PullMergePlan {
  let repository: String
  let detail: GithubPullDetail
  let choice: PullMergeChoice

  var pull: GithubPull { detail.pull }
  var merge: GithubMerge { detail.merge }
  var parts: [GithubStack.Part] { GithubMerge.parts(of: pull.number, in: detail.stack) }
  var stacked: Bool { parts.count > 1 }
  var moved: Bool { merge.head != choice.head }

  var readiness: GithubMergeReadiness {
    merge.readiness(number: pull.number, draft: pull.draft, base: pull.base, parts: parts)
  }

  var summary: String {
    stacked
      ? "Merges them into \(detail.stack?.base ?? pull.base) on GitHub from the bottom up, stopping at the first one a rule blocks."
      : "Merges \(pull.branch) into \(pull.base) on GitHub."
  }
}

@Observable
final class PullMergeForm {
  var method: GithubMergeMethod?
  var bypass = false
  private(set) var sending = false
  private(set) var problem: String?

  func chosen(_ plan: PullMergePlan) -> GithubMergeMethod? { method ?? plan.merge.preferredChoice }

  func ready(_ plan: PullMergePlan) -> Bool {
    !sending && !plan.moved && chosen(plan) != nil && plan.readiness.allows(bypass: bypass)
  }

  func send(_ plan: PullMergePlan, _ app: AppModel, merged: (GithubMergeOutcome) async -> Void) async {
    guard let client = app.client, let chosen = chosen(plan) else { return }

    sending = true
    problem = nil

    defer { sending = false }

    do {
      let outcome = try await app.queries.mutate(
        GitHubService.merge(
          plan.repository, plan.pull.number, method: chosen, head: plan.choice.head,
          bypass: plan.readiness.skippable && bypass))

      await merged(outcome)
    } catch {
      problem = VisorError.reaching(client.host, failed: error)?.message
    }
  }
}
