import Foundation

public struct JiraMappingRules: Decodable, Sendable {
  public struct StageCopy: Decodable, Sendable, Hashable {
    public let name: String
    public let meaning: String
    public let optional: Bool?
  }

  public let workStages: [String]
  public let endStages: [String]
  public let mappings: [String]
  public let stageCopy: [String: StageCopy]

  public static var shared: JiraMappingRules { Contract.shared.jiraMapping }

  public func copy(for place: String) -> StageCopy {
    stageCopy[place] ?? StageCopy(name: place, meaning: "", optional: nil)
  }

  public func isOptional(_ place: String) -> Bool {
    copy(for: place).optional == true
  }
}

public struct JiraMappingCard: Sendable, Hashable, Identifiable {
  public let id: String
  public let name: String
  public let column: String?
  public let place: String?

  public init(id: String, name: String, column: String?, place: String?) {
    self.id = id
    self.name = name
    self.column = column
    self.place = place
  }
}

public enum JiraBoardWarning: Sendable, Hashable, Identifiable {
  case unmapped(column: String, statuses: [String])
  case uncovered(stage: String, removed: Bool)

  public var id: String {
    switch self {
    case .unmapped(let column, _): "unmapped:\(column)"
    case .uncovered(let stage, _): "uncovered:\(stage)"
    }
  }

  public var message: String {
    switch self {
    case .unmapped(_, let statuses):
      let joined = statuses.formatted(.list(type: .and).locale(Locale(identifier: "en_US")))
      let one = statuses.count == 1
      let verb = one ? "is" : "are"
      let pronoun = one ? "it" : "them"
      return "\(joined) \(verb) new. Visor won't act on \(pronoun) until you map \(pronoun)."
    case .uncovered(let stage, let removed):
      let left = removed ? " since its column left the board" : ""
      if stage == "building" { return "Building has no status\(left), so intake can't start tickets." }
      let stageName = JiraMappingRules.shared.copy(for: stage).name
      return "\(stageName) has no status\(left). Visor can't tell when a ticket gets there."
    }
  }
}

extension JiraBoard {
  public var mappingCards: [JiraMappingCard] {
    columns.flatMap { column in
      let split = Set(column.statuses.map { stages[$0.id] }).count > 1

      return column.statuses.map { status in
        JiraMappingCard(
          id: status.id,
          name: status.name,
          column: split && status.name != column.name ? column.name : nil,
          place: stages[status.id]
        )
      }
    }
  }

  public func placing(_ statusId: String, in place: String) -> JiraBoard {
    var nextStages = stages

    nextStages[statusId] = place

    return JiraBoard(
      id: id, name: name, projectKeys: projectKeys, columns: columns, stages: nextStages, backlog: backlog)
  }

  public var hasShownStatus: Bool {
    columns.contains { column in column.statuses.contains { stages[$0.id] != "ignore" } }
  }

  public var warnings: [JiraBoardWarning] {
    let present = Set(columns.flatMap { $0.statuses.map(\.id) })

    let unmapped: [JiraBoardWarning] = columns.compactMap { column in
      let missing = column.statuses.filter { stages[$0.id] == nil }

      return missing.isEmpty ? nil : .unmapped(column: column.name, statuses: missing.map(\.name))
    }

    var covered = Set<String>()
    var lost = Set<String>()

    for (id, place) in stages {
      if present.contains(id) {
        covered.insert(place)
      } else {
        lost.insert(place)
      }
    }

    var needed = ["building"]

    for place in JiraMappingRules.shared.mappings
    where place != "ignore" && lost.contains(place) && !needed.contains(place) {
      needed.append(place)
    }

    for place in lost.sorted() where place != "ignore" && !needed.contains(place) { needed.append(place) }

    let uncovered: [JiraBoardWarning] = needed.compactMap { stage in
      covered.contains(stage) ? nil : .uncovered(stage: stage, removed: lost.contains(stage))
    }

    return unmapped + uncovered
  }

  public var jsonValue: JSONValue {
    var dict: [String: JSONValue] = [
      "name": .string(name),
      "projectKeys": .array(projectKeys.map(JSONValue.string)),
      "columns": .array(
        columns.map { column in
          .object([
            "name": .string(column.name),
            "statuses": .array(
              column.statuses.map { .object(["id": .string($0.id), "name": .string($0.name)]) }
            ),
          ])
        }
      ),
      "stages": .object(stages.mapValues(JSONValue.string)),
    ]

    if let id { dict["id"] = .number(Double(id)) }

    if let backlog { dict["backlog"] = .string(backlog) }

    return .object(dict)
  }

  public static func linkedProjectKeys(in boards: [JiraBoard]) -> [String] {
    var seen = Set<String>()

    return boards.flatMap(\.projectKeys).filter { seen.insert($0).inserted }
  }
}
