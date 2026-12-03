import Foundation

struct GithubContract: Decodable, Sendable {
  struct Filter: Decodable, Sendable {
    let id: String
    let label: String
  }

  struct Filters: Decodable, Sendable {
    let authored: [Filter]
    let history: [Filter]
    let review: [Filter]
    let runs: [Filter]
  }

  let guidedReview: String
  let mergeMethods: [String: String]
  let filters: Filters
}

public struct ListFilter<Item>: Sendable, Identifiable {
  public let id: String
  public let label: String
  let test: @Sendable (Item) -> Bool
}

public enum GithubFilters {
  private static var words: GithubContract.Filters { Contract.shared.github.filters }

  public static var authored: [ListFilter<GithubPull>] {
    words.authored.map { word in ListFilter(id: word.id, label: word.label) { $0.standing == word.id } }
  }

  public static var history: [ListFilter<GithubPull>] {
    words.history.map { word in ListFilter(id: word.id, label: word.label) { $0.state.rawValue == word.id } }
  }

  public static var review: [ListFilter<GithubPull>] {
    words.review.map { word in ListFilter(id: word.id, label: word.label) { $0.reviewStanding == word.id } }
  }

  public static var runs: [ListFilter<GithubRun>] {
    words.runs.map { word in ListFilter(id: word.id, label: word.label) { $0.state.rawValue == word.id } }
  }
}

public struct GithubListFilter: Sendable, Hashable {
  public var show: Set<String> = []
  // oxlint-disable-next-line visor/comments
  /// A workflow belongs to its repository, so the web drops the chosen one with any repository change.
  public var repositories: Set<String> = [] { didSet { workflows = [] } }
  public var labels: Set<String> = []
  public var workflows: Set<String> = []

  public init() {}

  public var narrows: Bool { !(show.isEmpty && repositories.isEmpty && labels.isEmpty && workflows.isEmpty) }

  public var history: [PullState] { [PullState.merged, .closed].filter { show.contains($0.rawValue) } }

  public struct Narrowed<Item> {
    public let shown: [Item]
    public let counts: [String: Int]
    public let repositories: [FilterOption]
    public let labels: [FilterOption]
    public let workflows: [FilterOption]
  }

  // oxlint-disable-next-line visor/comments
  /// Repository first, then workflow and label, then the state, so each choice counts what the ones
  /// before it leave, as shared `narrowList` does.
  public func narrow<Item>(
    _ items: [Item], by filters: [ListFilter<Item>], repository: (Item) -> String,
    workflow: (Item) -> String? = { _ in nil }, labels names: (Item) -> [String] = { _ in [] }
  ) -> Narrowed<Item> {
    let inRepository = items.filter { repositories.isEmpty || repositories.contains(repository($0)) }
    let inWorkflow = inRepository.filter { workflows.isEmpty || workflow($0).map(workflows.contains) == true }
    let inLabel = inWorkflow.filter { labels.isEmpty || names($0).contains(where: labels.contains) }
    let chosen = filters.filter { show.contains($0.id) }

    return Narrowed(
      shown: chosen.isEmpty ? inLabel : inLabel.filter { item in chosen.contains { $0.test(item) } },
      counts: Dictionary(
        uniqueKeysWithValues: filters.map { filter in (filter.id, inLabel.filter(filter.test).count) }),
      repositories: Self.values(items.map(repository)),
      labels: Self.values(inWorkflow.flatMap(names)),
      workflows: Self.values(inRepository.compactMap(workflow)))
  }

  private static func values(_ names: [String]) -> [FilterOption] {
    Dictionary(grouping: names) { $0 }
      .map { FilterOption(name: $0.key, count: $0.value.count) }
      .sorted { $0.name.localizedStandardCompare($1.name) == .orderedAscending }
  }
}

extension Array where Element == GithubPull {
  public var unique: [GithubPull] {
    var seen = Set<String>()

    return filter { seen.insert($0.id).inserted }
  }
}
