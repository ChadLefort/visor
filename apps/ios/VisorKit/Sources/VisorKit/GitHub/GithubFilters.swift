import Foundation

// oxlint-disable-next-line visor/comments
/// Where one of the owner's pull requests stands, as Needs you and the web's list filters read it.
/// A copy of `pullStanding` in packages/shared/src/needs-you/needs-you.ts.
public enum PullStanding: Sendable {
  case changes, failing, ready, waiting, draft, closed
}

extension GithubPull {
  public var standing: PullStanding {
    if state != .open { return .closed }

    if draft { return .draft }

    if review == .changes { return .changes }

    if checks == .failed || mergeable == "conflicting" { return .failing }

    return review == .approved && checks == .passed && mergeable == "mergeable" ? .ready : .waiting
  }

  public var needsAttention: Bool { standing == .changes || standing == .failing }

  var reviewable: Bool { state == .open && checks != .failed && mergeable != "conflicting" }
}

public struct ListFilter<Item>: Sendable, Identifiable {
  public let id: String
  public let label: String
  let test: @Sendable (Item) -> Bool
}

// oxlint-disable-next-line visor/comments
/// The web's GitHub list filters, copied from apps/app/src/web/github/filters.ts.
public enum GithubFilters {
  public static let authored: [ListFilter<GithubPull>] = [
    ListFilter(id: "attention", label: "Needs attention") { $0.needsAttention },
    ListFilter(id: "waiting", label: "Waiting") { $0.standing == .waiting },
    ListFilter(id: "ready", label: "Ready") { $0.standing == .ready },
    ListFilter(id: "draft", label: "Drafts") { $0.standing == .draft },
  ]

  public static let history: [ListFilter<GithubPull>] = [
    ListFilter(id: PullState.merged.rawValue, label: "Merged") { $0.state == .merged },
    ListFilter(id: PullState.closed.rawValue, label: "Closed") { $0.state == .closed },
  ]

  public static let review: [ListFilter<GithubPull>] = [
    ListFilter(id: "ready", label: "Ready to review") { $0.reviewable },
    ListFilter(id: "attention", label: "Needs work") { $0.state == .open && !$0.reviewable },
  ]

  public static let runs: [ListFilter<GithubRun>] = [
    ListFilter(id: "failed", label: "Failed") { $0.state == .failed },
    ListFilter(id: "running", label: "Running") { $0.state == .running },
    ListFilter(id: "passed", label: "Passed") { $0.state == .passed },
  ]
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
  /// before it leave, as the web's `narrow` does.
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
