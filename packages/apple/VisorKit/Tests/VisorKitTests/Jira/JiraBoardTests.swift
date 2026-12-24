import Foundation
import Testing

@testable import VisorKit

private struct BoardFilterFixtures: Decodable {
  struct Filter: Decodable {
    let text: String
    let people: Set<String>
    let types: Set<String>
  }

  struct Option: Decodable, Equatable {
    let name: String
    let count: Int
  }

  struct Case: Decodable {
    let name: String
    let filter: Filter
    let shown: [String]
    let types: [Option]
  }

  let issues: [JiraIssue]
  let cases: [Case]
  let people: [String]
}

private struct BoardListFixtures: Decodable {
  struct Group: Decodable, Equatable {
    let key: String
    let name: String
    let boards: [Int]
  }

  struct Case: Decodable {
    let query: String
    let groups: [Group]
  }

  let boards: [JiraBoardSummary]
  let groups: [Case]
}

private struct MappingCase: Decodable {
  struct Card: Decodable, Equatable {
    let id: String
    let name: String
    let column: String?
    let place: String?
  }

  struct Warning: Decodable {
    let kind: String
    let column: String?
    let statuses: [String]?
    let stage: String?
    let removed: Bool?
    let text: String

    var warning: JiraBoardWarning? {
      if kind == "unmapped", let column, let statuses { return .unmapped(column: column, statuses: statuses) }

      if kind == "uncovered", let stage, let removed { return .uncovered(stage: stage, removed: removed) }

      return nil
    }
  }

  let name: String
  let board: JiraBoard
  let cards: [Card]
  let warnings: [Warning]
}

@Test func mapsStatusesAndWarnsLikeTheWeb() throws {
  let cases: [MappingCase] = try sharedFixture("apps/app/src/web/jira/jira-mapping.fixtures.json")

  for item in cases {
    let cards = item.board.mappingCards.map {
      MappingCase.Card(id: $0.id, name: $0.name, column: $0.column, place: $0.place)
    }

    #expect(cards == item.cards, "\(item.name)")
    #expect(item.board.warnings == item.warnings.map(\.warning), "\(item.name)")
    #expect(item.board.warnings.map(\.message) == item.warnings.map(\.text), "\(item.name)")
  }
}

@Test func narrowsTheBoardLikeTheWeb() throws {
  let fixtures: BoardFilterFixtures = try sharedFixture("packages/shared/src/jira/board-filter.fixtures.json")

  for item in fixtures.cases {
    var filter = JiraBoardFilter()

    filter.text = item.filter.text
    filter.people = item.filter.people
    filter.types = item.filter.types

    #expect(fixtures.issues.filter(filter.holds).map(\.key) == item.shown, "\(item.name)")
    #expect(
      filter.types(shown: fixtures.issues).map { BoardFilterFixtures.Option(name: $0.name, count: $0.count) }
        == item.types, "\(item.name)")
  }

  #expect(JiraBoardFilter().people(shown: fixtures.issues, all: fixtures.issues).map(\.id) == fixtures.people)
}

@Test func groupsAndFindsBoardsLikeTheWeb() throws {
  let fixtures: BoardListFixtures = try sharedFixture("packages/shared/src/jira/jira-board-list.fixtures.json")

  for item in fixtures.groups {
    let groups = JiraBoardList.grouped(fixtures.boards.filter { $0.matches(item.query) })

    #expect(
      groups.map { BoardListFixtures.Group(key: $0.key, name: $0.name, boards: $0.boards.map(\.id)) } == item.groups,
      "\(item.query)")
  }
}

@Test func keepsSomeoneChosenWhoTheBoardNoLongerShows() throws {
  let issues: [JiraIssue] = try fixture("jira-board.json")
  var filter = JiraBoardFilter()

  filter.people = ["demo-rick"]

  let shown = issues.filter { $0.assignee?.accountId != "demo-rick" }

  #expect(filter.people(shown: shown, all: issues).map(\.id).contains("demo-rick"))
  #expect(!JiraBoardFilter().people(shown: shown, all: issues).map(\.id).contains("demo-rick"))
}

@Test func marksTheTicketsChatsAreOn() throws {
  let dashboard: Dashboard = try fixture("dashboard.json")

  #expect(dashboard.linkedTicketKeys == ["TEST-428", "TEST-429", "TEST-431", "TEST-433", "TEST-436"])
}

@Test func readsWhetherTheBoardListIsComplete() throws {
  let json =
    #"{"boards":[{"id":1,"name":"Sprint","type":"scrum"}],"complete":false,"readAt":"2026-12-01T00:00:00.000Z"}"#
  let list = try JSONDecoder().decode(JiraBoardList.self, from: Data(json.utf8))

  #expect(!list.complete)
  #expect(list.readDate != nil)
  #expect(list.boards.first?.typeLabel == "Scrum")
}

@Test func placingAStatusSettlesItsWarnings() throws {
  let board = JiraBoard(
    id: 42,
    name: "Sprint",
    projectKeys: ["TEST"],
    columns: [
      .init(name: "To Do", statuses: [.init(id: "1", name: "To Do")]),
      .init(name: "QA", statuses: [.init(id: "2", name: "In QA"), .init(id: "3", name: "QA Passed")]),
      .init(name: "Review", statuses: [.init(id: "4", name: "Code Review")]),
    ],
    stages: ["1": "new", "2": "testing", "3": "approved"]
  )

  let moved = board.placing("4", in: "building")

  #expect(moved.stages["4"] == "building")
  #expect(moved.warnings.isEmpty)
  #expect(moved.hasShownStatus)

  let allIgnored = JiraBoard(
    id: 42,
    name: "Sprint",
    projectKeys: ["TEST"],
    columns: [.init(name: "To Do", statuses: [.init(id: "1", name: "To Do")])],
    stages: ["1": "ignore"]
  )

  #expect(!allIgnored.hasShownStatus)
  #expect(JiraMappingRules.shared.workStages == ["new", "building", "review", "testing", "approved"])
  #expect(JiraMappingRules.shared.endStages == ["merged", "done", "stopped"])
  #expect(JiraMappingRules.shared.isOptional("done"))
  #expect(!JiraMappingRules.shared.isOptional("building"))
}

@Test func readsWhetherTheDescriptionCanBeEdited() throws {
  let detail: JiraIssueDetail = try fixture("jira-issue.json")

  #expect(detail.descriptionEditable)
  #expect(detail.descriptionLocked == nil)
}
