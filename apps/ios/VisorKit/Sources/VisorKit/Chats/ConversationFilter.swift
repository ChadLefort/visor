import Foundation

public struct ConversationFilter: Decodable, Hashable, Identifiable, Sendable {
  public let id: String
  public let label: String
  public let group: String
  let match: String
  let value: String?

  func keeps(_ item: Ticket, waiting: Set<String>) -> Bool {
    switch match {
    case "attention": waiting.contains(item.key)
    case "running": item.status == .running
    case "completed": item.status == .completed
    case "chat": item.isChat
    case "ticket": !item.isChat
    case "source": item.source == value
    case "linked": item.pullRequest != nil || item.linkedTicket != nil
    case "origin": item.isChat && item.origin == value
    case "section": item.section == value
    case "stage": item.kind.hasStages && item.stage == value
    default: false
    }
  }
}

public struct ConversationFilters: Sendable {
  struct Group: Decodable, Sendable {
    let label: String
    let from: String?
    let options: [ConversationFilter]
  }

  public struct Choice: Hashable, Identifiable, Sendable {
    public let id: String
    public let label: String
    public let count: Int
    public let disabled: Bool
  }

  public struct Heading: Hashable, Identifiable, Sendable {
    public let label: String
    public let choices: [Choice]

    public var id: String { label }
  }

  let groups: [Group]

  public static var chats: Self { Self(groups: Contract.shared.chatFilters) }
  public static var work: Self { Self(groups: Contract.shared.workFilters) }

  public func options(_ rows: [Ticket], chosen: Set<String>, projects: [Project]) -> [ConversationFilter] {
    groups.flatMap { group in
      let built: [ConversationFilter] =
        switch group.from {
        case "section": Self.projects(rows, chosen: chosen, projects: projects)
        case "stage": Self.stages(rows, chosen: chosen)
        default: []
        }

      return built.map {
        ConversationFilter(id: $0.id, label: $0.label, group: group.label, match: $0.match, value: $0.value)
      } + group.options
    }
  }

  private static func projects(_ rows: [Ticket], chosen: Set<String>, projects: [Project]) -> [ConversationFilter] {
    let prefix = Contract.shared.sections.projectPrefix
    let kept = chosen.filter { $0.hasPrefix(prefix) }.map { String($0.dropFirst(prefix.count)) }
    let names = Dictionary(projects.map { ($0.path, $0.name) }) { first, _ in first }
    var seen = Set<String>()

    return (projects.map(\.path) + rows.compactMap(\.repository) + kept).filter { seen.insert($0).inserted }
      .map { path in
        let id = prefix + path

        return ConversationFilter(
          id: id, label: names[path] ?? ProjectGroups.repositoryName(path), group: "", match: "section",
          value: id)
      }
      .sorted { $0.label.lowercased() < $1.label.lowercased() }
  }

  private static func stages(_ rows: [Ticket], chosen: Set<String>) -> [ConversationFilter] {
    let staged = rows.filter(\.kind.hasStages)
    let current = Set(staged.map(\.stage))
    let kept = chosen.filter { $0.hasPrefix("stage:") }.map { String($0.dropFirst("stage:".count)) }.sorted()
    var seen = Set<String>()

    return (staged.flatMap { $0.stages.map(\.id) + [$0.stage] }.filter(current.contains) + kept)
      .filter { seen.insert($0).inserted }
      .map { id in
        let label = staged.first { $0.stage == id }?.stageName(id) ?? Ticket.fallbackStageName(id)

        return ConversationFilter(id: "stage:\(id)", label: label, group: "", match: "stage", value: id)
      }
  }
}

extension [ConversationFilter] {
  public func keeps(_ item: Ticket, chosen: Set<String>, waiting: Set<String>) -> Bool {
    Dictionary(grouping: filter { chosen.contains($0.id) }, by: \.group).values.allSatisfy { group in
      group.contains { $0.keeps(item, waiting: waiting) }
    }
  }

  public func menu(_ rows: [Ticket], chosen: Set<String>, waiting: Set<String>) -> [ConversationFilters.Heading] {
    var labels: [String] = []

    for option in self where !labels.contains(option.group) { labels.append(option.group) }

    let prefix = Contract.shared.sections.projectPrefix

    return labels.compactMap { label in
      let choices = filter { $0.group == label }
        .map { option in
          let count = rows.count { option.keeps($0, waiting: waiting) }

          return ConversationFilters.Choice(
            id: option.id, label: option.label, count: count, disabled: count == 0 && !chosen.contains(option.id))
        }
        .filter {
          chosen.contains($0.id) || $0.id.hasPrefix(prefix) || ($0.count > 0 && $0.count < rows.count)
        }

      return choices.isEmpty ? nil : ConversationFilters.Heading(label: label, choices: choices)
    }
  }
}

extension [ConversationFilters.Heading] {
  public func showsMenu(chosen: Set<String>) -> Bool {
    flatMap(\.choices).count > 1 || !chosen.isEmpty
  }
}
