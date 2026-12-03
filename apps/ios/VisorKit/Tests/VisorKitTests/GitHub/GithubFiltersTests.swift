import Foundation
import Testing

@testable import VisorKit

private func pull(
  _ number: Int, repository: String = "octo/app", state: String = "open", draft: Bool = false,
  review: String = "none", mergeable: String = "mergeable", checks: String = "passed", labels: [String] = []
) throws -> GithubPull {
  let named = labels.map { #"{"name":"\#($0)"}"# }.joined(separator: ",")

  return try JSONDecoder().decode(
    GithubPull.self,
    from: Data(
      #"{"repository":"\#(repository)","number":\#(number),"title":"Pull \#(number)","url":"https://github.com/\#(repository)/pull/\#(number)","author":"ada","draft":\#(draft),"state":"\#(state)","branch":"b","base":"main","additions":1,"deletions":0,"review":"\#(review)","mergeable":"\#(mergeable)","checks":"\#(checks)","labels":[\#(named)],"updatedAt":"2026-11-01T00:00:00Z","stage":"review","statusLabel":"Open"}"#
        .utf8))
}

private func narrowed(
  _ pulls: [GithubPull], _ filters: [ListFilter<GithubPull>], _ filter: GithubListFilter
)
  -> GithubListFilter.Narrowed<GithubPull>
{
  filter.narrow(pulls, by: filters, repository: \.repository, labels: { $0.labels.map(\.name) })
}

@Test func eachOpenPullStandsInOneAuthoredFilter() throws {
  let pulls = try [
    pull(1, review: "changes"), pull(2, checks: "failed"), pull(3, mergeable: "conflicting"),
    pull(4, review: "approved"), pull(5), pull(6, draft: true, checks: "failed"),
  ]
  let counts = narrowed(pulls, GithubFilters.authored, GithubListFilter()).counts

  #expect(counts == ["attention": 3, "waiting": 1, "ready": 1, "draft": 1])
}

@Test func reviewRequestsSplitByWhetherTheyCanBeReviewed() throws {
  var filter = GithubListFilter()

  filter.show = ["attention"]

  let pulls = try [pull(1), pull(2, checks: "failed"), pull(3, mergeable: "conflicting")]

  #expect(narrowed(pulls, GithubFilters.review, filter).shown.map(\.number) == [2, 3])
}

@Test func choicesOfOneKindWidenAndKindsNarrow() throws {
  var filter = GithubListFilter()

  filter.show = ["merged", "draft"]
  filter.repositories = ["octo/app"]

  let pulls = try [
    pull(1, state: "merged"), pull(2, draft: true), pull(3), pull(4, repository: "octo/site", state: "merged"),
  ]
  let result = narrowed(pulls, GithubFilters.authored + GithubFilters.history, filter)

  #expect(result.shown.map(\.number) == [1, 2])
  #expect(result.repositories.map(\.name) == ["octo/app", "octo/site"])
  #expect(filter.history == [.merged])
}

@Test func labelsCountOnlyWhatTheRepositoryLeaves() throws {
  var filter = GithubListFilter()

  filter.repositories = ["octo/app"]
  filter.labels = ["bug"]

  let pulls = try [
    pull(1, labels: ["bug", "ui"]), pull(2, labels: ["ui"]), pull(3, repository: "octo/site", labels: ["docs"]),
  ]
  let result = narrowed(pulls, GithubFilters.authored, filter)

  #expect(result.shown.map(\.number) == [1])
  #expect(result.labels == [.init(name: "bug", count: 1), .init(name: "ui", count: 2)])
}

@Test func anotherRepositoryDropsTheChosenWorkflow() {
  var filter = GithubListFilter()

  filter.repositories = ["octo/app"]
  filter.workflows = ["CI"]
  filter.labels = ["bug"]
  filter.repositories.insert("octo/site")

  #expect(filter.workflows.isEmpty)
  #expect(filter.labels == ["bug"])
}

@Test func readsTheSamePullOnceAcrossLists() throws {
  #expect(try [pull(1), pull(2), pull(1)].unique.map(\.number) == [1, 2])
}
