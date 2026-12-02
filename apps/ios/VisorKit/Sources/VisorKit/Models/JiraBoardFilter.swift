import Foundation

public struct JiraBoardFilter: Sendable, Hashable {
  public struct Person: Sendable, Hashable, Identifiable {
    public let id: String
    public let person: JiraPerson?
  }

  public struct Option: Sendable, Hashable, Identifiable {
    public let name: String
    public let count: Int

    public var id: String { name }
  }

  public var text = ""
  public var mine = false
  public var people: Set<String> = []
  public var types: Set<String> = []

  public init() {}

  public var narrows: Bool { mine || !people.isEmpty || !types.isEmpty }

  public mutating func clear() {
    mine = false
    people = []
    types = []
  }

  public func holds(_ issue: JiraIssue) -> Bool {
    let typed = text.trimmingCharacters(in: .whitespaces)

    return (!mine || issue.mine == true)
      && (people.isEmpty || people.contains(Self.account(issue)))
      && (types.isEmpty || types.contains(issue.type))
      && (typed.isEmpty || "\(issue.key) \(issue.parent?.key ?? "") \(issue.summary)".localizedStandardContains(typed))
  }

  public func people(shown: [JiraIssue], all: [JiraIssue]) -> [Person] {
    var seen = Set<String>()

    return (shown + all.filter { people.contains(Self.account($0)) })
      .filter { seen.insert(Self.account($0)).inserted }
      .map { Person(id: Self.account($0), person: $0.assignee) }
      .sorted { first, second in
        guard let one = first.person, let other = second.person else {
          return first.person == nil && second.person != nil
        }

        return one.name.localizedCompare(other.name) == .orderedAscending
      }
  }

  public func types(shown: [JiraIssue]) -> [Option] {
    var others = self

    others.types = []

    return Dictionary(grouping: shown.filter(others.holds), by: \.type)
      .map { Option(name: $0.key, count: $0.value.count) }
      .sorted { $0.name.localizedCompare($1.name) == .orderedAscending }
  }

  private static func account(_ issue: JiraIssue) -> String { issue.assignee?.accountId ?? "" }
}
