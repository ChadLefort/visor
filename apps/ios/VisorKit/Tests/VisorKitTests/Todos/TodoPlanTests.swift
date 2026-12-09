import Foundation
import Testing

@testable import VisorKit

private func todo(_ fields: String, id: String = "t1") throws -> OwnerTodo {
  let json = """
    {"id":"\(id)","title":"Review the plan","notes":"Before the call","revision":1,"createdAt":"2026-11-01T00:00:00Z",
    "updatedAt":"2026-11-01T00:00:00Z"\(fields)}
    """

  return try JSONDecoder().decode(OwnerTodo.self, from: Data(json.utf8))
}

@Test func repeatsFromTheDueDateInTheTodosZone() throws {
  let chicago = try #require(TimeZone(identifier: "America/Chicago"))
  let due = try #require(ISO8601.date("2026-11-21T15:00:00Z"))

  #expect(
    TodoRepeat.weekly.schedule(due: due, zone: chicago, current: nil)
      == CronSchedule.weekly(days: [6], times: ["09:00"]).json)
  #expect(
    TodoRepeat.monthly.schedule(due: due, zone: chicago, current: nil)
      == CronSchedule.monthly(day: 21, times: ["09:00"]).json)
}

private struct RepeatCases: Decodable {
  struct Case: Decodable {
    let kind: String
    let schedule: JSONValue?
  }

  struct Due: Decodable {
    let weekday: Int
    let day: Int
    let time: String
  }

  struct Schedules: Decodable {
    let due: Due
    let current: JSONValue
    let cases: [Case]
  }

  let kinds: [Case]
  let schedules: Schedules
}

@Test func readsAndBuildsRepeatsLikeTypeScript() throws {
  let cases = try sharedFixture("packages/shared/src/todos/todo-repeat.fixtures.json", as: RepeatCases.self)
  let due = cases.schedules.due

  try #require(!cases.kinds.isEmpty && !cases.schedules.cases.isEmpty)

  for item in cases.kinds { #expect(TodoRepeat(item.schedule).rawValue == item.kind) }

  for item in cases.schedules.cases {
    let kind = try #require(TodoRepeat(rawValue: item.kind))

    #expect(
      kind.schedule(weekday: due.weekday, day: due.day, time: due.time, current: cases.schedules.current)
        == item.schedule, "\(item.kind)")
  }
}

@Test func picksTheDaysOfAWeeklyRepeat() {
  #expect(
    TodoRepeat.on([3, 1], CronSchedule.weekly(days: [6], times: ["09:00"]).json)
      == CronSchedule.weekly(days: [1, 3], times: ["09:00"]).json)
}

@Test func anEditChangesTheRepeatAndStartOnlyWhenAsked() throws {
  let repeating = try todo(
    #","dueAt":"2026-11-21T15:00:00Z","timeZone":"America/Chicago","repeat":{"kind":"monthly","day":21,"times":["09:00"]},"start":{"chat":true}"#
  )
  let due = try #require(repeating.due)

  #expect(repeating.edit(title: "A", notes: "", due: due)["repeat"] == repeating.schedule)
  let cleared = repeating.edit(title: "A", notes: "", due: due, plan: TodoPlan(repeating: nil, start: nil))

  #expect(cleared["repeat"] == nil)
  #expect(cleared["start"] == nil)
  #expect(repeating.edit(title: "A", notes: "", due: due)["start"] == .object(["chat": .bool(true)]))
}

@Test func setsHowStartRunsItAsTheWebDoes() {
  let both: JSONValue = .object([
    "chat": .bool(true), "workflow": .string("research"), "instance": .string("https://mac"),
  ])

  #expect(RunsAs(both, autoIsChat: false) == .chat)
  #expect(RunsAs(both, autoIsChat: true) == .workflow("research"))
  #expect(RunsAs(nil, autoIsChat: false) == .auto)
  #expect(
    RunsAs.workflow("default").applied(to: both)
      == .object(["workflow": .string("default"), "instance": .string("https://mac")]))
  #expect(RunsAs.auto.applied(to: .object(["chat": .bool(true)])) == nil)

  let model = ModelReference(provider: "anthropic", modelId: "m")
  let set = TodoStartModel.applied(model, to: nil)

  #expect(TodoStartModel.of(set) == model)
  #expect(TodoStartModel.applied(nil, to: set) == nil)
  #expect(
    WorkflowName.all([
      "workflows": .array([.object(["id": .string("r"), "name": .string("Research"), "stages": .array([])])])
    ])
      == [WorkflowName(id: "default", name: "Default"), WorkflowName(id: "r", name: "Research")])
}

@Test func filtersADoneTodoOnlyByWhatItIs() throws {
  let ticketed = try todo(#","ticket":"AP-12""#)
  let done = try todo(#","completedAt":"2026-11-02T00:00:00Z""#, id: "t2")
  let jira = TodoFilter.jiraProjects(["jiraProjects": .object(["AP": .array([.string("/repos/visor")])])])
  var filter = TodoFilter()

  filter.projects = ["/repos/visor"]
  #expect(filter.keeps(ticketed, work: [:], jiraProjects: jira))
  #expect(!filter.keeps(ticketed, work: [:], jiraProjects: [:]))

  filter = TodoFilter()
  filter.state = .inProgress
  #expect(filter.keeps(done, work: [:], jiraProjects: jira))
}

private struct FilterCases: Decodable {
  struct Item: Decodable {
    let id: String
    let title: String
    let notes: String
    let ticket: String?
    let project: String?
  }

  struct Filters: Decodable {
    let state: String?
    let show: String?
    let q: String?
    let projects: [String]
  }

  struct Case: Decodable {
    let name: String
    let filters: Filters
    let kept: [String]
  }

  struct Project: Decodable, Equatable {
    let path: String
    let name: String
    let count: Int
  }

  let jiraProjects: [String: [String]]
  let names: [String: String]
  let todos: [Item]
  let work: [String: String]
  let cases: [Case]
  let counts: [String: Int]
  let projects: [Project]
}

private func ownerTodo(_ item: FilterCases.Item) throws -> OwnerTodo {
  struct Wire: Encodable {
    let id: String
    let title: String
    let notes: String
    let ticket: String?
    let project: String?
    let revision = 1
    let createdAt = "2026-11-01T00:00:00Z"
    let updatedAt = "2026-11-01T00:00:00Z"
  }

  let wire = Wire(id: item.id, title: item.title, notes: item.notes, ticket: item.ticket, project: item.project)

  return try JSONDecoder().decode(OwnerTodo.self, from: JSONEncoder().encode(wire))
}

@Test func filtersTodosLikeTypeScript() throws {
  let cases = try sharedFixture("packages/shared/src/todos/todo-filters.fixtures.json", as: FilterCases.self)
  let todos = try cases.todos.map(ownerTodo)
  let work = cases.work.mapValues { TodoWork(state: $0) }

  try #require(!cases.cases.isEmpty)

  for item in cases.cases {
    var filter = TodoFilter()

    filter.text = item.filters.q ?? ""
    if let state = item.filters.state { filter.state = TodoFilter.State(rawValue: state) }
    filter.general = item.filters.show == "general"
    filter.projects = Set(item.filters.projects)

    let kept = todos.filter { filter.keeps($0, work: work, jiraProjects: cases.jiraProjects) }

    #expect(kept.map(\.id) == item.kept, "\(item.name)")
  }

  for state in TodoFilter.State.allCases {
    #expect(TodoFilter.count(state, of: todos, work: work) == cases.counts[state.rawValue], "\(state.rawValue)")
  }

  let projects = TodoFilter.projects(todos, jiraProjects: cases.jiraProjects) { cases.names[$0] ?? $0 }

  #expect(projects.map { FilterCases.Project(path: $0.path, name: $0.name, count: $0.count) } == cases.projects)
}

@Test func readsTheLinkedAnswerForATodoThatMayRunElsewhere() throws {
  let local = try todo("")
  let sent = try todo(#","start":{"instance":"https://mac"}"#, id: "t2")
  let asked = try todo(#","asked":["https://mac"]"#, id: "t3")
  let finished = try todo(#","asked":["https://mac"]"#, id: "t4")
  let todos = [local, sent, asked, finished]
  let here = [
    "t1": TodoWork(state: "not-started"), "t2": TodoWork(state: "not-started"),
    "t3": TodoWork(state: "needs-you", key: "A"), "t4": TodoWork(state: "finished", key: "B"),
  ]
  let there = [
    "t1": TodoWork(state: "in-progress", key: "C", on: "https://mac"),
    "t2": TodoWork(state: "in-progress", key: "D", on: "https://mac"),
    "t3": TodoWork(state: "needs-you", key: "A"),
  ]

  #expect(TodoWork.of(todos, here: here, there: nil) == ["t1": TodoWork(state: "not-started")])
  #expect(
    TodoWork.of(todos, here: here, there: there) == [
      "t1": TodoWork(state: "not-started"), "t2": TodoWork(state: "in-progress", key: "D", on: "https://mac"),
      "t3": TodoWork(state: "needs-you", key: "A"), "t4": TodoWork(state: "finished", key: "B"),
    ])
  #expect(
    TodoWork.of([sent], here: here, there: ["t2": TodoWork(state: "unknown", on: "https://mac")])["t2"]?.state
      == "unknown")
  #expect(TodoWork.of([sent], here: here, there: [:])["t2"] == TodoWork(state: "not-started"))
  #expect(TodoWork.of(todos, here: nil, there: there).isEmpty)

  var filter = TodoFilter()
  filter.state = .inProgress
  #expect(filter.keeps(sent, work: TodoWork.of(todos, here: here, there: there), jiraProjects: [:]))
}

private struct ProjectCase: Decodable {
  struct Fields: Decodable {
    let project: String?
    let ticket: String?
  }

  let name: String
  let todo: Fields
  let jiraProjects: [String: [String]]
  let project: String?
}

@Test(arguments: try sharedFixture("packages/shared/src/todos/todo-project.fixtures.json", as: [ProjectCase].self))
private func listsATodoUnderTheProjectTheWebDoes(_ item: ProjectCase) throws {
  let fields = try JSONEncoder().encode(["project": item.todo.project, "ticket": item.todo.ticket])
  let extra = String(decoding: fields, as: UTF8.self).dropFirst().dropLast()
  let listed = try todo(",\(extra)")

  #expect(TodoFilter.project(of: listed, jiraProjects: item.jiraProjects) == item.project, "\(item.name)")
}
