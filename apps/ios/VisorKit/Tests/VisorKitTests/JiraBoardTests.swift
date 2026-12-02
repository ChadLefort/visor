import Foundation
import Testing

@testable import VisorKit

@Test func offersTheBoardsPeopleByNameThenUnassigned() throws {
  let issues: [JiraIssue] = try fixture("jira-board.json")
  let people = JiraBoardFilter().people(shown: issues, all: issues)

  #expect(people.map(\.id) == ["demo-cave", "demo-chell", "demo-doug", "demo-rick", ""])
  #expect(people.first?.person?.name == "Cave Lindqvist")
}

@Test func keepsSomeoneChosenWhoTheBoardNoLongerShows() throws {
  let issues: [JiraIssue] = try fixture("jira-board.json")
  var filter = JiraBoardFilter()

  filter.people = ["demo-rick"]

  let shown = issues.filter { $0.assignee?.accountId != "demo-rick" }

  #expect(filter.people(shown: shown, all: issues).map(\.id).contains("demo-rick"))
  #expect(!JiraBoardFilter().people(shown: shown, all: issues).map(\.id).contains("demo-rick"))
}

@Test func narrowsTheBoardByPeopleTypesAndText() throws {
  let issues: [JiraIssue] = try fixture("jira-board.json")
  var filter = JiraBoardFilter()

  filter.people = ["demo-doug", ""]
  #expect(issues.filter(filter.holds).map(\.key) == ["TEST-419", "TEST-421", "TEST-423", "TEST-440", "TEST-445"])

  filter.types = ["Bug"]
  #expect(issues.filter(filter.holds).isEmpty)
  #expect(filter.narrows)

  filter.clear()
  filter.text = "test-450"
  #expect(issues.filter(filter.holds).map(\.key) == ["TEST-450"])
}

@Test func countsTypesLeftByTheOtherFiltersOnly() throws {
  let issues: [JiraIssue] = try fixture("jira-board.json")
  var filter = JiraBoardFilter()

  filter.types = ["Bug"]
  #expect(filter.types(shown: issues) == [.init(name: "Story", count: issues.count)])

  filter.people = ["demo-rick"]
  #expect(filter.types(shown: issues) == [.init(name: "Story", count: 1)])
}

@Test func marksTheTicketsChatsAreOn() throws {
  let dashboard: Dashboard = try fixture("dashboard.json")

  #expect(dashboard.linkedTicketKeys == ["TEST-428", "TEST-429", "TEST-431", "TEST-433", "TEST-436"])
}

@Test func groupsBoardsByProjectWithLooseOnesLast() throws {
  let json = #"""
    {"boards":[
      {"id":3,"name":"Loose","type":"kanban"},
      {"id":1,"name":"Sprint","type":"scrum","project":{"key":"AP","name":"Apps"}},
      {"id":2,"name":"Ops","type":"kanban","project":{"key":"OPS","name":"Operations"}},
      {"id":4,"name":"Apps kanban","type":"kanban","project":{"key":"AP","name":"Apps"}}
    ],"complete":false,"readAt":"2026-12-01T00:00:00.000Z"}
    """#
  let list = try JSONDecoder().decode(JiraBoardList.self, from: Data(json.utf8))
  let groups = JiraBoardList.grouped(list.boards)

  #expect(!list.complete)
  #expect(groups.map(\.name) == ["Apps", "Operations", "Other boards"])
  #expect(groups.first?.boards.map(\.id) == [1, 4])
  #expect(list.boards.filter { $0.matches("ops") }.map(\.id) == [2])
  #expect(list.boards.filter { $0.matches("AP") }.map(\.id) == [1, 4])
}

@Test func readsWhetherTheDescriptionCanBeEdited() throws {
  let detail: JiraIssueDetail = try fixture("jira-issue.json")

  #expect(detail.descriptionEditable)
  #expect(detail.descriptionLocked == nil)
}
