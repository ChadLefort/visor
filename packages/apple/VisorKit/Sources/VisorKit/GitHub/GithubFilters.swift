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

  let mergeMethods: [String: String]
  let reviewEvents: [String: String]
  let filters: Filters
}

public struct ListFilter<Item>: Sendable, Identifiable {
  public let id: String
  public let label: String
  let group: String
  let alwaysListed: Bool
  let test: @Sendable (Item) -> Bool

  public init(
    id: String, label: String, group: String = "", alwaysListed: Bool = false, test: @escaping @Sendable (Item) -> Bool
  ) {
    self.id = id
    self.label = label
    self.group = group
    self.alwaysListed = alwaysListed
    self.test = test
  }

  public func grouped(_ group: String) -> Self {
    Self(id: id, label: label, group: group, alwaysListed: alwaysListed, test: test)
  }

  public static func narrow(_ items: [Item], by filters: [Self], chosen: Set<String>) -> [Item] {
    let groups = Dictionary(grouping: filters.filter { chosen.contains($0.id) }, by: \.group).values

    return items.filter { item in groups.allSatisfy { group in group.contains { $0.test(item) } } }
  }

  public static func menu(_ items: [Item], filters: [Self], chosen: Set<String>) -> [ConversationFilters.Heading] {
    filters.grouped(by: \.group).compactMap { group in
      let choices = group.items.compactMap { filter -> ConversationFilters.Choice? in
        let count = items.count(where: filter.test)
        let isChosen = chosen.contains(filter.id)

        guard isChosen || filter.alwaysListed || (count > 0 && count < items.count) else { return nil }

        return ConversationFilters.Choice(
          id: filter.id, label: filter.label, count: count, disabled: count == 0 && !isChosen)
      }

      return choices.isEmpty ? nil : ConversationFilters.Heading(label: group.key, choices: choices)
    }
  }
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
