import Foundation
import Testing

@testable import VisorKit

private func todo(_ fields: String) throws -> OwnerTodo {
  let json = """
    {"id":"t1","title":"Review the plan","notes":"Before the call","revision":1,"createdAt":"2026-11-01T00:00:00Z",
    "updatedAt":"2026-11-01T00:00:00Z"\(fields)}
    """

  return try JSONDecoder().decode(OwnerTodo.self, from: Data(json.utf8))
}

@Test func repeatsFromTheDueDateInTheTodosZone() throws {
  let chicago = try #require(TimeZone(identifier: "America/Chicago"))
  let due = try #require(ISO8601.date("2026-11-21T15:00:00Z"))

  #expect(
    TodoRepeat.daily.schedule(due: due, zone: chicago, current: nil)
      == CronSchedule.weekly(days: Array(0...6), times: ["09:00"]).json)
  #expect(
    TodoRepeat.weekly.schedule(due: due, zone: chicago, current: nil)
      == CronSchedule.weekly(days: [6], times: ["09:00"]).json)
  #expect(
    TodoRepeat.monthly.schedule(due: due, zone: chicago, current: nil)
      == CronSchedule.monthly(day: 21, times: ["09:00"]).json)
  #expect(TodoRepeat.never.schedule(due: due, zone: chicago, current: .null) == nil)
  #expect(TodoRepeat.custom.schedule(due: due, zone: chicago, current: .string("kept")) == .string("kept"))
}

@Test func readsHowATodoRepeats() {
  #expect(TodoRepeat(nil) == .never)
  #expect(TodoRepeat(CronSchedule.weekly(days: Array(0...6), times: ["09:00"]).json) == .daily)
  #expect(TodoRepeat(CronSchedule.weekly(days: [1, 3], times: ["09:00"]).json) == .weekly)
  #expect(TodoRepeat(CronSchedule.monthly(day: 3, times: ["09:00"]).json) == .monthly)
  #expect(TodoRepeat(CronSchedule.interval(every: 2, unit: .hours).json) == .custom)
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

  #expect(TodoRunsAs(both, autoIsChat: false) == .chat)
  #expect(TodoRunsAs(both, autoIsChat: true) == .workflow("research"))
  #expect(TodoRunsAs(nil, autoIsChat: false) == .auto)
  #expect(
    TodoRunsAs.workflow("default").applied(to: both)
      == .object(["workflow": .string("default"), "instance": .string("https://mac")]))
  #expect(TodoRunsAs.auto.applied(to: .object(["chat": .bool(true)])) == nil)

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

@Test func filtersTodosAsTheWebDoes() throws {
  let general = try todo("")
  let ticketed = try todo(#","id":"t2","ticket":"AP-12""#.replacingOccurrences(of: #","id":"t2""#, with: ""))
  let project = try todo(#","project":"/repos/visor""#)
  let done = try todo(#","completedAt":"2026-11-02T00:00:00Z""#)
  let work = ["t1": TodoWork(state: "in-progress", key: "TEST-1")]
  var filter = TodoFilter()

  filter.text = "  ap-12 "
  #expect(filter.keeps(ticketed, work: [:]))
  #expect(!filter.keeps(general, work: [:]))

  filter = TodoFilter()
  filter.general = true
  #expect(filter.keeps(general, work: [:]))
  #expect(!filter.keeps(ticketed, work: [:]) && !filter.keeps(project, work: [:]))

  filter = TodoFilter()
  filter.projects = ["/repos/visor"]
  #expect(filter.keeps(project, work: [:]) && !filter.keeps(general, work: [:]))

  filter = TodoFilter()
  filter.state = .inProgress
  #expect(filter.keeps(general, work: work))
  #expect(!filter.keeps(general, work: [:]))
  #expect(filter.keeps(done, work: [:]))
}
