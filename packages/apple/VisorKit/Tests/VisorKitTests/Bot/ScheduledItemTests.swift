import Foundation
import Testing

@testable import VisorKit

private func todo(_ fields: String = "") throws -> OwnerTodo {
  try decoded(
    #"{"id":"todo-1","title":"Water the potato","notes":"","revision":1,"createdAt":"2026-11-01T00:00:00Z","#
      + #""updatedAt":"2026-11-01T00:00:00Z"\#(fields)}"#)
}

private func cron(_ fields: String, runs: String = "[]") throws -> Cron {
  try decoded(
    """
    {"id":"cron-1","name":"Briefing","prompt":"Sum up","timeZone":"America/Chicago","enabled":true,"summary":"Daily",
    "runs":\(runs)\(fields)}
    """)
}

@Test func aTodoIsScheduledForWhenItsDueAndStaysOffUntilTurnedOn() throws {
  let item = ScheduledItem(
    try todo(
      #","series":"todo-0","dueAt":"2026-11-03T15:30:00Z","timeZone":"America/Chicago","conversationKeys":["chat-1"]"#))
  let draft = CronDraft(item)
  let body = draft.body(for: nil)

  #expect(draft.name == "Water the potato")
  #expect(!draft.enabled)
  #expect(body["schedule"] == CronSchedule.once(at: "2026-11-03T09:30").json)
  #expect(body["timeZone"] == .string("America/Chicago"))
  #expect(
    body["context"]
      == .object(["todoIds": .array([.string("todo-0")]), "conversationKeys": .array([.string("chat-1")])]))
}

@Test func anEventIsScheduledForTomorrowMorningWithItsLinks() throws {
  let event: VisorEvent = try decoded(
    #"{"id":"event-1","title":"Review","body":"","revision":1,"links":{"todoIds":["todo-1"],"conversationKeys":[]},"#
      + #""time":{"kind":"timed","start":"2026-11-05T15:00:00Z","end":"2026-11-05T16:00:00Z","timeZone":"Europe/Berlin"}}"#
  )
  let now = try #require(ISO8601.date("2026-11-02T22:30:00Z"))
  let body = CronDraft(ScheduledItem(event), now: now).body(for: nil)

  #expect(body["schedule"] == CronSchedule.once(at: "2026-11-03T09:00").json)
  #expect(body["timeZone"] == .string("Europe/Berlin"))
  #expect(
    body["context"] == .object(["eventIds": .array([.string("event-1")]), "todoIds": .array([.string("todo-1")])]))
}

@Test func aLongTitleIsCutToWhatACronCanBeCalled() throws {
  let long = String(repeating: "potato ", count: 40)
  let event: VisorEvent = try decoded(
    #"{"id":"event-1","title":"\#(long)","body":"","revision":1,"time":{"kind":"all-day"}}"#)

  #expect(CronDraft(ScheduledItem(event)).name.count == CronDraft.maxName)
}

@Test func aScheduleCoversWhatItsContextNames() throws {
  let scheduled = try cron(#","context":{"todoIds":["todo-1"],"eventIds":["event-1"]}"#)

  #expect(scheduled.covers("todo-1"))
  #expect(scheduled.covers("event-1"))
  #expect(!scheduled.covers("todo-2"))
  #expect(!(try cron("").covers("todo-1")))
}

@Test func onlyAOneTimeScheduleThatRanIsFinished() throws {
  let once = #","schedule":{"kind":"once","at":"2026-11-01T09:00"}"#
  let ran = #"[{"at":"2026-11-01T09:00:00Z","status":"started"}]"#

  #expect(try cron(once, runs: ran).finished)
  #expect(!(try cron(once).finished))
  #expect(!(try cron(once + #","nextRunAt":"2026-11-02T09:00:00Z""#, runs: ran).finished))
  #expect(!(try cron(#","schedule":{"kind":"weekly","days":[1],"times":["07:00"]}"#, runs: ran).finished))
}

@Test func aCronWithNoNextRunSaysWhetherItFinishedOrIsOff() throws {
  let once = #","schedule":{"kind":"once","at":"2026-11-01T09:00"}"#
  let ran = #"[{"at":"2026-11-01T09:00:00Z","status":"started"}]"#
  let next = #","nextRunAt":"2026-11-02T09:00:00Z""#

  #expect(try cron(once, runs: ran).next(enabled: false) { $0 } == "Done")
  #expect(try cron(once).next(enabled: false) { $0 } == "Off")
  #expect(try cron(next).next(enabled: false) { $0 } == "Off")
  #expect(try cron(next).next(enabled: true) { $0 } == "2026-11-02T09:00:00Z")
}
