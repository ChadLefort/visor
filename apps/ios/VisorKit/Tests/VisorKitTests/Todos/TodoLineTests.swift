import Foundation
import Testing

@testable import VisorKit

private func todo(_ fields: String) throws -> OwnerTodo {
  let json = """
    {"id":"t1","title":"Ship it","notes":"","revision":1,"createdAt":"2026-11-01T00:00:00Z",
    "updatedAt":"2026-11-01T00:00:00Z"\(fields)}
    """

  return try JSONDecoder().decode(OwnerTodo.self, from: Data(json.utf8))
}

private let now = Date(timeIntervalSince1970: 1_797_000_000)

private func due(in seconds: TimeInterval, _ extra: String = "") throws -> OwnerTodo {
  try todo(#","dueAt":"\#(ISO8601.string(now.addingTimeInterval(seconds)))""# + extra)
}

private let done = #","completedAt":"2026-11-02T00:00:00Z""#

private func cron(_ id: String, todos: [String], next: String? = "2026-12-20T15:00:00Z") throws -> Cron {
  let json = """
    {"id":"\(id)","name":"Run","prompt":"Go","timeZone":"UTC","enabled":true,"revision":1,
    "createdAt":"2026-11-01T00:00:00Z","updatedAt":"2026-11-01T00:00:00Z",\(next.map { #""nextRunAt":"\#($0)","# } ?? "")
    "summary":"Weekly","runs":[],"context":{"todoIds":[\(todos.map { "\"\($0)\"" }.joined(separator: ","))]}}
    """

  return try JSONDecoder().decode(Cron.self, from: Data(json.utf8))
}

@Test func saysTodayTomorrowOrTheDate() throws {
  let calendar = Calendar.current
  let noon = calendar.date(bySettingHour: 12, minute: 0, second: 0, of: now) ?? now
  let soon = try due(in: noon.timeIntervalSince(now) + 3600)

  #expect(soon.dueLine(now: noon)?.hasPrefix("Today, ") == true)
  #expect(soon.dueLine(time: false, now: noon) == "Today")
  #expect(try due(in: noon.timeIntervalSince(now) + 86_400).dueLine(time: false, now: noon) == "Tomorrow")
  #expect(try due(in: 400 * 86_400).dueLine(time: false, now: now)?.contains("2028") == true)
  #expect(try todo("").dueLine() == nil)
}

@Test func aFarMomentNamesItsDateEvenTomorrow() {
  let tomorrow = now.addingTimeInterval(86_400)
  let far = OwnerTodo.moment(tomorrow, near: false, now: now)

  #expect(far.hasPrefix(tomorrow.formatted(.dateTime.month(.abbreviated).day()) + ", "))
  #expect(OwnerTodo.moment(tomorrow, near: true, now: now).hasPrefix("Tomorrow, "))
}

@Test func anOpenTodoPastItsTimeIsOverdueButADoneOneIsnt() throws {
  #expect(try due(in: -3 * 86_400).dueLine(now: now)?.hasPrefix("Overdue · ") == true)
  #expect(try due(in: -3 * 86_400).overdue(at: now))
  #expect(try due(in: -3 * 86_400, done).dueLine(now: now)?.hasPrefix("Overdue") == false)
  #expect(try !due(in: -3 * 86_400, done).overdue(at: now))
  #expect(try !due(in: 3600).overdue(at: now))
}

@Test func namesHowItRepeats() throws {
  #expect(try todo(#","repeat":{"kind":"weekly","days":[1],"times":["09:00"]}"#).repeatLine == "Repeats weekly")
  #expect(try todo(#","repeat":{"kind":"monthly","day":5,"times":["09:00"]}"#).repeatLine == "Repeats monthly on day 5")
  #expect(try todo("").repeatLine == nil)
}

@Test func namesAnUpcomingDay() {
  let calendar = Calendar.current
  let later = calendar.date(byAdding: .day, value: 3, to: now) ?? now

  #expect(TodoGroups.dayLabel(now.addingTimeInterval(86_400), now: now) == "Tomorrow")
  #expect(
    TodoGroups.dayLabel(later, now: now) == later.formatted(.dateTime.weekday(.abbreviated).month(.abbreviated).day()))
  #expect(TodoGroups.dayLabel(now.addingTimeInterval(400 * 86_400), now: now).contains("2028"))
}

@Test func readsWhereAStartStands() {
  #expect(TodoRun(nil) == .idle)
  #expect(TodoRun(TodoWork(state: TodoFilter.State.inProgress.rawValue)) == .working(needsYou: false))
  #expect(TodoRun(TodoWork(state: TodoFilter.State.needsYou.rawValue)) == .working(needsYou: true))
  #expect(TodoRun(TodoWork(state: "unknown")) == .unknown)
}

@Test func linksItsChatsButNotTheOneAStartWorksIn() throws {
  let first = try demoTicket(["key": "chat-1", "status": "waiting"])
  let second = try demoTicket(["key": "chat-2", "status": "completed"])
  let other = try demoTicket(["key": "chat-3", "status": "running"])
  let linked = try todo(#","conversationKeys":["chat-1","chat-2"]"#)

  #expect(linked.linkedChats([first, second, other], working: nil).map(\.key) == ["chat-1", "chat-2"])
  #expect(linked.linkedChats([first, second, other], working: "chat-2").map(\.key) == ["chat-1"])
}

@Test func asksIfItsDoneOnceEveryLinkedChatHasAnswered() throws {
  let answered = [try demoTicket(["key": "chat-1", "status": "waiting"])]
  let running = answered + [try demoTicket(["key": "chat-2", "status": "running"])]
  let open = try todo("")

  #expect(open.asksIfDone(linked: answered, working: nil))
  #expect(!open.asksIfDone(linked: running, working: nil))
  #expect(!open.asksIfDone(linked: answered, working: "chat-9"))
  #expect(!open.asksIfDone(linked: [], working: nil))
  #expect(try !todo(done).asksIfDone(linked: answered, working: nil))
}

@Test func findsTheCronsThatRunForItsSeries() throws {
  let crons = [try cron("a", todos: ["s1"]), try cron("b", todos: ["t1"]), try cron("c", todos: ["s1"], next: nil)]
  let repeating = #","series":"s1","repeat":{"kind":"weekly","days":[1],"times":["09:00"]}"#

  #expect(try todo(#","series":"s1""#).nextRuns(crons).map(\.id) == ["a"])
  #expect(try todo("").nextRuns(crons).map(\.id) == ["b"])
  #expect(try todo(repeating + done).nextRuns(crons).isEmpty)
}
