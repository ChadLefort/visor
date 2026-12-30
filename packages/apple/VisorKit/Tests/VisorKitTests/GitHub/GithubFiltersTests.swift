import Foundation
import Testing

@testable import VisorKit

private struct ListFixtures: Decodable {
  struct Option: Decodable, Equatable {
    let name: String
    let count: Int
  }

  struct Choice: Decodable {
    let show: Set<String>
    let repositories: Set<String>
    let workflows: Set<String>
    let labels: Set<String>
  }

  struct Case: Decodable {
    let name: String
    let items: String
    let lists: [String]
    let choice: Choice
    let shown: [Int]
    let counts: [String: Int]
    let repositories: [Option]
    let workflows: [Option]
    let labels: [Option]
  }

  let pulls: [GithubPull]
  let runs: [GithubRun]
  let cases: [Case]
}

private func listFixtures() throws -> ListFixtures {
  try sharedFixture("packages/shared/src/github/pull-lists.fixtures.json")
}

private func options(_ values: [FilterOption]) -> [ListFixtures.Option] {
  values.map { ListFixtures.Option(name: $0.name, count: $0.count) }
}

private func narrowing(_ choice: ListFixtures.Choice) -> GithubListFilter {
  var filter = GithubListFilter()

  filter.repositories = choice.repositories
  filter.show = choice.show
  filter.workflows = choice.workflows
  filter.labels = choice.labels

  return filter
}

private func pullFilters(_ lists: [String]) -> [ListFilter<GithubPull>] {
  lists.flatMap { list -> [ListFilter<GithubPull>] in
    switch list {
    case "authored": GithubFilters.authored
    case "history": GithubFilters.history
    case "review": GithubFilters.review
    default: []
    }
  }
}

@Test func narrowsTheListsLikeTheWeb() throws {
  let fixtures = try listFixtures()

  for item in fixtures.cases {
    let filter = narrowing(item.choice)

    if item.items == "runs" {
      let result = filter.narrow(
        fixtures.runs, by: GithubFilters.runs, repository: \.repository, workflow: { $0.workflow })

      #expect(result.shown.map(\.id) == item.shown, "\(item.name)")
      #expect(result.counts == item.counts, "\(item.name)")
      #expect(options(result.repositories) == item.repositories, "\(item.name)")
      #expect(options(result.workflows) == item.workflows, "\(item.name)")
    } else {
      let result = filter.narrow(
        fixtures.pulls, by: pullFilters(item.lists), repository: \.repository, labels: { $0.labels.map(\.name) })

      #expect(result.shown.map(\.number) == item.shown, "\(item.name)")
      #expect(result.counts == item.counts, "\(item.name)")
      #expect(options(result.repositories) == item.repositories, "\(item.name)")
      #expect(options(result.labels) == item.labels, "\(item.name)")
    }
  }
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
  let pulls = try listFixtures().pulls

  #expect((pulls + pulls.prefix(2)).unique(by: \.id).map(\.number) == pulls.map(\.number))
}
