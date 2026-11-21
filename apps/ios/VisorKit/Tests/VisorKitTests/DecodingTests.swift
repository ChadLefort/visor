import Foundation
import Testing

@testable import VisorKit

/// Captured from `bun run dev:demo`, so the models keep reading what the server sends.
private func fixture(_ name: String) throws -> Data {
  try Data(contentsOf: Bundle.module.url(forResource: "Fixtures/\(name)", withExtension: nil)!)
}

@Test func decodesTheDemoDashboard() throws {
  let dashboard = try JSONDecoder().decode(Dashboard.self, from: fixture("dashboard.json"))

  #expect(dashboard.tickets.count == 5)
  #expect(dashboard.chats?.isEmpty == false)
  #expect(dashboard.conversation("TEST-428")?.status == .approval)
}

@Test func rebuildsTheDemoConversation() throws {
  var parser = ServerSentEventParser()
  var feed = ConversationFeed()

  for event in parser.feed(try fixture("conversation.sse")) {
    #expect(feed.receive(event) == .updated)
  }

  let snapshot = try #require(feed.snapshot)

  #expect(snapshot.ticket.key == "TEST-428")
  #expect(snapshot.messages.contains { $0.role == .tool })
  #expect(snapshot.agent.model.id.isEmpty == false)
}

@Test func streamsAReplyAndRestartsOnAGap() throws {
  var feed = ConversationFeed()
  let snapshot = String(decoding: try fixture("conversation.sse"), as: UTF8.self)
    .components(separatedBy: "\n").first { $0.hasPrefix("data: ") }!.dropFirst(6)

  #expect(feed.receive(.init(event: "snapshot", data: String(snapshot))) == .updated)
  #expect(feed.receive(.init(event: "patch", data: #"{"revision":1,"set":{"partial":"Hel"}}"#)) == .updated)
  #expect(feed.receive(.init(event: "patch", data: #"{"revision":2,"text":[["partial",3,"lo"]]}"#)) == .updated)
  #expect(feed.snapshot?.partial == "Hello")

  let appended =
    #"{"revision":3,"append":{"from":\#(feed.snapshot!.messages.count),"items":[{"id":"x","role":"assistant","text":"Hello"}]},"set":{"partial":""}}"#

  #expect(feed.receive(.init(event: "patch", data: appended)) == .updated)
  #expect(feed.snapshot?.messages.last?.text == "Hello")
  #expect(feed.receive(.init(event: "patch", data: #"{"revision":9,"set":{}}"#)) == .restart)
}

@Test func saysWhereAConversationItCantReadWentWrongRatherThanStartingAgain() throws {
  var feed = ConversationFeed()
  let snapshot = String(decoding: try fixture("conversation.sse"), as: UTF8.self)
    .components(separatedBy: "\n").first { $0.hasPrefix("data: ") }!.dropFirst(6)

  #expect(feed.receive(.init(event: "snapshot", data: String(snapshot))) == .updated)

  let appended =
    #"{"revision":1,"append":{"from":\#(feed.snapshot!.messages.count),"items":[{"id":"x","text":"Hello"}]}}"#

  guard case .unreadable(let summary) = feed.receive(.init(event: "patch", data: appended)) else {
    Issue.record("A message without a role read as something else")

    return
  }

  #expect(summary.contains("role"))
}

@Test func decodesTheDemoNeeds() throws {
  let needs = try JSONDecoder().decode(Needs.self, from: fixture("needs.json"))

  #expect(!needs.rows.isEmpty)
  #expect(needs.rows.contains { $0.kind == "approval" && $0.primary?.id == "approve" })
  #expect(needs.rows.allSatisfy { !$0.detail.contains("<harness>") })
}

@Test func readsTheDemoCronsInWords() throws {
  let dashboard = try JSONDecoder().decode(Dashboard.self, from: fixture("dashboard.json"))
  let crons = try #require(dashboard.crons)
  let briefing = try #require(crons.first { $0.title == "Morning briefing" })

  #expect(crons.count == 6)
  #expect(briefing.isEnabled)
  #expect(briefing.nextRun != nil)
  #expect(briefing.schedule?.summary == "Weekdays at 7:00 AM")
  #expect(
    crons.first { $0.title == "Weekend dependency review" }?.schedule?.summary
      == "Saturdays at 9:00 AM, 1:00 PM and 5:00 PM")
  #expect(crons.first { $0.title == "Triage new error reports" }?.schedule?.summary == "Every hour")
  #expect(
    crons.first { $0.title == "Prepare chamber review" }?.schedule?.summary == "Once on Sat, Nov 21, 2026, 9:00 AM")
}

@Test func describesEverySchedule() throws {
  func summary(_ json: String) throws -> String {
    try JSONDecoder().decode(Cron.Schedule.self, from: Data(json.utf8)).summary
  }

  #expect(try summary(#"{"kind":"monthly","day":22,"times":["18:30"]}"#) == "Monthly on the 22nd at 6:30 PM")
  #expect(try summary(#"{"kind":"monthly","day":12,"times":["00:00"]}"#) == "Monthly on the 12th at 12:00 AM")
  #expect(try summary(#"{"kind":"interval","every":15,"unit":"minutes"}"#) == "Every 15 minutes")
  #expect(try summary(#"{"kind":"weekly","days":[0,6],"times":["09:00"]}"#) == "Weekends at 9:00 AM")
  #expect(try summary(#"{"kind":"weekly","days":[1,3],"times":["09:00"]}"#) == "Mon and Wed at 9:00 AM")
  #expect(try summary(#"{"kind":"hourly"}"#) == "Hourly")
}

@Test func readsDiscordWhenItsSetUp() throws {
  var dashboard = try JSONSerialization.jsonObject(with: fixture("dashboard.json")) as! [String: Any]

  dashboard["discord"] = ["connected": true, "bot": "Visor#0001", "home": false]

  let decoded = try JSONDecoder().decode(
    Dashboard.self, from: JSONSerialization.data(withJSONObject: dashboard))

  #expect(decoded.discord == DiscordStatus(connected: true, bot: "Visor#0001", home: false, error: nil))
}

@Test func decodesTheDemoPersona() throws {
  let memory = try JSONDecoder().decode(MemoryFiles.self, from: fixture("memory.json"))

  #expect(memory.text(.soul).hasPrefix("You are Visor"))
  #expect(!memory.text(.user).isEmpty)
  #expect(memory.limit(.soul) == 8000)
}

@Test func decodesTheDemoHeartbeat() throws {
  let heartbeat = try JSONDecoder().decode(Heartbeat.self, from: fixture("heartbeat.json"))

  #expect(heartbeat.settings["enabled"]?.bool == false)
  #expect(heartbeat.settings["everyMinutes"]?.number == 30)
  #expect(heartbeat.settings["windows"]?.array?.count == 2)
  #expect(heartbeat.settings["channel"]?.string == "discord")
  #expect(heartbeat.beats?.isEmpty == true)
}

@Test func decodesTheDemoHomeAssistant() throws {
  let home = try JSONDecoder().decode(HomeAssistant.self, from: fixture("home-assistant.json"))

  #expect(home.tokenSet)
  #expect(!home.voiceKeySet)
  #expect(home.status?.connected == true)
  #expect(home.status?.location == "Aperture Enrichment Center")
  #expect(home.address == nil)
}

@Test func readsTheLinkedGroupAndWhatsOnThere() throws {
  let view = try JSONDecoder().decode(
    LinkView.self,
    from: Data(
      ##"{"linked":true,"self":"https://chell.aperture.example","master":"https://chell.aperture.example","members":[{"url":"https://chell.aperture.example","name":"Visor"},{"url":"https://glados.aperture.example","name":"GLaDOS","color":"#ff8800"}],"sync":{"todos":false,"calendar":false}}"##
        .utf8))

  #expect(view.others.map(\.name) == ["GLaDOS"])

  let now = try JSONDecoder().decode(
    [LinkedNow].self,
    from: Data(
      #"[{"instance":{"url":"https://glados.aperture.example","name":"GLaDOS"},"items":[{"key":"TEST-9","summary":"Audit the migrations","status":"approval","updatedAt":"2026-11-20T10:00:00Z","origin":"someday"}]},{"instance":{"url":"https://wheatley.aperture.example","name":"Wheatley"},"items":[],"error":"Wheatley is busy."}]"#
        .utf8))

  #expect(now.first?.items.first?.status == .approval)
  #expect(now.last?.error == "Wheatley is busy.")
  #expect(try JSONDecoder().decode(LinkView.self, from: Data(#"{"linked":false}"#.utf8)).members.isEmpty)
}

@Test func groupsTodosByTheOwnersDay() throws {
  func todo(_ id: String, due: String? = nil, done: String? = nil) -> OwnerTodo {
    OwnerTodo(
      id: id, title: id, notes: "", dueAt: due, timeZone: nil, schedule: nil, conversationKeys: nil, urls: nil,
      ticket: nil, project: nil, start: nil, revision: 0, completedAt: done, createdAt: "", updatedAt: "")
  }

  var calendar = Calendar(identifier: .gregorian)

  calendar.timeZone = try #require(TimeZone(identifier: "America/Chicago"))

  let now = try #require(ISO8601.date("2026-11-20T18:00:00Z"))
  let groups = TodoGroups(
    [
      todo("overdue", due: "2026-11-19T15:00:00.000Z"), todo("later", due: "2026-11-21T15:00:00Z"),
      todo("someday"), todo("tonight", due: "2026-11-21T03:00:00Z"), todo("done", done: "2026-11-20T10:00:00Z"),
    ], now: now, calendar: calendar)

  #expect(groups.today.map(\.id) == ["overdue", "tonight"])
  #expect(groups.upcoming.map { $0.todos.map(\.id) } == [["later"]])
  #expect(groups.someday.map(\.id) == ["someday"])
  #expect(groups.completed.map(\.id) == ["done"])
}

@Test func readsTheDashboardsTodos() throws {
  let todo = try JSONDecoder().decode(
    OwnerTodo.self,
    from: Data(
      #"{"title":"Weekly dependency review","notes":"","dueAt":"2026-11-21T15:00:00.000Z","timeZone":"America/Chicago","repeat":{"kind":"weekly","days":[6],"times":["09:00"]},"id":"todo-1","revision":0,"createdAt":"x","updatedAt":"x"}"#
        .utf8))

  #expect(todo.repeats)
  #expect(todo.due != nil)
}

@Test func readsEveryCalendarIntoOneAgenda() throws {
  let sources = try JSONDecoder().decode(
    CalendarSources.self,
    from: Data(
      #"{"events":[{"title":"Chamber review","body":"","time":{"kind":"timed","start":"2026-11-20T20:00:00.000Z","end":"2026-11-20T21:00:00.000Z","timeZone":"America/Chicago"},"id":"event-1","revision":0,"createdAt":"x","updatedAt":"x"}],"home":[{"id":"h1","calendar":{"id":"calendar.releases","name":"Releases"},"title":"Go/no-go","time":{"kind":"timed","start":"2026-11-20T18:00:00.000Z","end":"2026-11-20T18:30:00.000Z"}}],"google":[{"id":"g1","calendar":{"id":"a","name":"Visor agent"},"title":"Renew the certificate","time":{"kind":"all-day","startDate":"2026-11-22","endDate":"2026-11-23"}}],"reminder":"10m"}"#
        .utf8))
  let agenda = Occurrence.all(sources)

  #expect(agenda.map(\.title) == ["Go/no-go", "Chamber review", "Renew the certificate"])
  #expect(agenda.last?.allDay == true)
  #expect(agenda.first?.calendarName == "Releases")
}

@Test func unknownValuesFromANewerServerStillDecode() throws {
  func read<T: Decodable>(_ type: T.Type, _ json: String) throws -> T {
    try JSONDecoder().decode(type, from: Data(json.utf8))
  }

  #expect(try read([MessageRole].self, #"["user","narrator"]"#) == [.user, .system])
  #expect(try read([TicketStatus].self, #"["waiting","paused"]"#) == [.waiting, .other("paused")])
  #expect(try read(TicketKind.self, #""meeting""#) == .general)
  #expect(try read(WorkflowMode.self, #""hybrid""#) == .manual)
  #expect(try read(ThinkingLevel.self, #""ultra""#) == .medium)
  #expect(try read(GithubCheckState.self, #""stale""#) == .neutral)
  #expect(try read(PullState.self, #""draft""#) == .open)
  #expect(try read(PullReview.self, #""commented""#) == .none)
}

@Test func writesInstantsAsTheServerTakesThem() throws {
  let instant = try #require(ISO8601.date("2026-11-21T07:00:00Z"))

  #expect(ISO8601.string(instant) == "2026-11-21T07:00:00.000Z")
}

@Test func readsAnInstantWrittenWithAnOffset() {
  #expect(ISO8601.date("2026-11-21T08:00:00.000+01:00") == ISO8601.date("2026-11-21T07:00:00Z"))
}

@Test func diffsAFileAgainstHead() {
  let lines = DiffLine.diff(from: "a\nb\nc", to: "a\nB\nc\nd")

  #expect(lines.map(\.kind) == [.context, .removed, .added, .context, .added])
  #expect(lines.map(\.text) == ["a", "b", "B", "c", "d"])
  #expect(lines.compactMap(\.number) == [1, 2, 3, 4])
}
