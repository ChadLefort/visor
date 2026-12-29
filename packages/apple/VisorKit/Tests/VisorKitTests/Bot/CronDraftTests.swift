import Foundation
import Testing

@testable import VisorKit

private func cron(_ fields: String) throws -> Cron {
  let json = """
    {"id":"cron-1","name":"Briefing","prompt":"Sum up","timeZone":"America/Chicago","enabled":true,"revision":2,
    "createdAt":"2026-11-01T00:00:00Z","updatedAt":"2026-11-01T00:00:00Z","nextRunAt":"2026-11-02T13:00:00Z",
    "summary":"Weekdays at 7:00 AM","runs":[{"at":"2026-11-01T13:00:00Z","status":"skipped","error":"Paused"}]\(fields)}
    """

  return try JSONDecoder().decode(Cron.self, from: Data(json.utf8))
}

@Test func aCronSaysWhereItRunsAndWhoItTells() throws {
  let schedule = #","schedule":{"kind":"weekly","days":[1],"times":["07:00"]}"#
  let plain = try cron(schedule)
  let busy = try cron(
    schedule
      + #","project":"/code/turret-calibration","script":"check.ts","discord":true,"inVm":true"#)

  #expect(plain.notes.isEmpty)
  #expect(busy.notes.map(\.text) == ["turret-calibration", "check.ts", "Posts to Discord", "Runs in a VM"])
  #expect(try cron(schedule + #","inVm":false"#).notes.isEmpty)
  #expect(try cron(schedule + #","discord":true,"discordDm":true"#).notes.map(\.text) == ["DMs you on Discord"])
}

@Test func aScheduleWithANumberNoCalendarHoldsIsNone() {
  #expect(
    CronSchedule(.object(["kind": .string("monthly"), "day": .number(1e300), "times": .array([.string("07:00")])]))
      == nil)
  #expect(
    CronSchedule(.object(["kind": .string("interval"), "every": .number(1e300), "unit": .string("hours")])) == nil)
}

@Test func anEditSendsBackTheCronWithoutWhatOnlyTheServerSets() throws {
  let briefing = try cron(
    #","schedule":{"kind":"weekly","days":[1,2,3,4,5],"times":["07:00"]},"model":{"provider":"anthropic","modelId":"m"},"#
      + #""context":{"todoIds":["todo-1"]},"inVm":true,"lastOutcome":"posted""#)
  var draft = CronDraft(briefing)

  draft.name = " Morning briefing "
  draft.days = [5, 1]
  draft.times = ["09:00", "07:00", "09:00"]

  let body = draft.body(for: briefing)

  #expect(
    Set(body.keys) == [
      "name", "prompt", "schedule", "timeZone", "enabled", "revision", "model", "context", "inVm",
    ])
  #expect(body["name"] == .string("Morning briefing"))
  #expect(body["revision"] == .number(2))
  #expect(body["inVm"] == .bool(true))
  #expect(body["schedule"] == CronSchedule.weekly(days: [1, 5], times: ["07:00", "09:00"]).json)
}

@Test func aScheduleThePhoneCantReadIsSentBackAsItWas() throws {
  let odd = try cron(#","schedule":{"kind":"cron","expression":"* * * * *"}"#)
  let draft = CronDraft(odd)

  #expect(!draft.editsSchedule)
  #expect(draft.problem() == nil)
  #expect(draft.body(for: odd)["schedule"] == .object(["kind": .string("cron"), "expression": .string("* * * * *")]))
}

@Test func readsEachKindOfSchedule() throws {
  let once = CronDraft(try cron(#","schedule":{"kind":"once","at":"2026-12-24T09:30"}"#))
  let monthly = CronDraft(try cron(#","schedule":{"kind":"monthly","day":31,"times":["08:00"]}"#))
  let interval = CronDraft(try cron(#","schedule":{"kind":"interval","every":2,"unit":"hours"}"#))

  #expect(once.kind == .once && once.at == "2026-12-24T09:30")
  #expect(monthly.schedule == .monthly(day: 31, times: ["08:00"]))
  #expect(interval.schedule == .interval(every: 2, unit: .hours))
}

@Test func aNewCronStartsWeekdayMorningsInThePhonesZone() throws {
  let zone = try #require(TimeZone(identifier: "Europe/Paris"))
  let draft = CronDraft(nil, now: Date(timeIntervalSince1970: 1_800_000_000), zone: zone)
  var named = draft

  named.name = "Check"
  named.prompt = "Look"

  #expect(draft.problem() == "Name the cron.")
  #expect(draft.schedule == .weekly(days: [1, 2, 3, 4, 5], times: ["09:00"]))
  #expect(draft.at == "2027-01-16T09:00")
  #expect(named.body(for: nil)["timeZone"] == .string("Europe/Paris"))
  #expect(named.body(for: nil)["revision"] == nil)
}

@Test func refusesSchedulesTheServerWould() throws {
  var draft = CronDraft(try cron(#","schedule":{"kind":"interval","every":30,"unit":"minutes"}"#))
  let chicago = try #require(CronDraft.calendar("America/Chicago"))
  let now = try #require(CronDraft.date(wallClock: "2026-12-01T12:00", calendar: chicago))

  #expect(draft.problem(now: now) == nil)
  draft.every = 4
  #expect(draft.problem(now: now) == "Run it every 5 minutes to 24 hours.")
  draft.unit = .hours
  draft.every = 169
  #expect(draft.problem(now: now) == "Run it every 1 to 168 hours.")
  draft.kind = .weekly
  draft.days = []
  #expect(draft.problem(now: now) == "Pick at least one day.")
  draft.kind = .once
  draft.at = "2026-12-01T11:59"
  #expect(draft.problem(now: now) == "Pick a time in the future.")
  draft.enabled = false
  #expect(draft.problem(now: now) == nil)
}

private struct ScheduleCase: Decodable, Sendable {
  let schedule: JSONValue
  let problem: String?
}

@Test(arguments: try sharedFixture("packages/shared/src/crons/crons.fixtures.json", as: [ScheduleCase].self))
private func namesTheScheduleProblemAsTheWebDoes(_ test: ScheduleCase) throws {
  #expect(try #require(CronSchedule(test.schedule)).problem == test.problem)
}

@Test func setsWhereRepliesGoAndWhatItKeeps() throws {
  let posting = try cron(
    #","schedule":{"kind":"interval","every":1,"unit":"hours"},"discord":true,"discordDm":true,"project":"/repos/visor""#
  )
  var draft = CronDraft(posting)

  #expect(draft.discord == .dm && draft.project == "/repos/visor")

  draft.discord = .channel

  let channel = draft.body(for: posting)

  #expect(channel["discord"] == .bool(true) && channel["discordDm"] == nil)

  draft.discord = .off
  draft.project = nil
  draft.keepFinishedRuns = true

  let body = draft.body(for: posting)

  #expect(body["discord"] == nil && body["discordDm"] == nil && body["project"] == nil)
  #expect(body["keepFinishedRuns"] == .bool(true))
}

@Test func showingOnlyTheReportIsKept() throws {
  let brief = try cron(#","reportOnly":true"#)
  var draft = CronDraft(brief)

  #expect(draft.reportOnly && draft.body(for: brief)["reportOnly"] == .bool(true))

  draft.reportOnly = false

  #expect(draft.body(for: brief)["reportOnly"] == nil)
}

private struct RunCase: Decodable, Sendable {
  let run: CronRun
  let label: String
  let failed: Bool
}

@Test(arguments: try sharedFixture("packages/shared/src/crons/cron-runs.fixtures.json", as: [RunCase].self))
private func namesAndJudgesRunsAsTheWebDoes(_ test: RunCase) {
  #expect(test.run.label == test.label)
  #expect(test.run.failed == test.failed)
}

@Test func readsACronWithoutASchedule() throws {
  #expect(try cron("").schedule == nil)
}

@Test func aScriptKeepsItsTimeLimitAndTakesItAwayWithIt() throws {
  let scripted = try cron(
    #","schedule":{"kind":"weekly","days":[1],"times":["07:00"]},"script":"inbox.sh","scriptTimeoutMinutes":15"#)
  var draft = CronDraft(scripted)

  #expect(draft.script == "inbox.sh" && draft.scriptMinutes == 15)
  #expect(draft.body(for: scripted)["scriptTimeoutMinutes"] == .number(15))

  draft.script = nil

  let body = draft.body(for: scripted)

  #expect(body["script"] == nil && body["scriptTimeoutMinutes"] == nil)
}

@Test func aNewCronSendsItsModelVMAndFastModeOnlyWhenChosen() throws {
  var draft = CronDraft(nil)

  #expect(draft.body(for: nil)["model"] == nil && draft.body(for: nil)["inVm"] == nil)

  let model = try JSONDecoder().decode(
    ModelOption.self, from: Data(#"{"provider":"anthropic","id":"m","name":"M","thinkingLevels":["low","high"]}"#.utf8))

  draft.model = ChosenModel(model, thinking: .off)
  draft.inVm = false
  draft.fast = true

  let body = draft.body(for: nil)

  #expect(
    body["model"]
      == .object(["provider": .string("anthropic"), "modelId": .string("m"), "thinkingLevel": .string("low")]))
  #expect(body["inVm"] == .bool(false) && body["fast"] == .bool(true))
}

@Test func aCronKeepsItsThinkingOnANewModelAndOtherwiseFallsBackToOff() throws {
  let option = { (levels: String) in
    try JSONDecoder().decode(
      ModelOption.self, from: Data(#"{"provider":"anthropic","id":"m","name":"M","thinkingLevels":\#(levels)}"#.utf8))
  }
  var draft = CronDraft(nil)

  #expect(draft.thinking == .off)
  draft.choose(try option(#"["off","high"]"#), thinking: .high)
  draft.choose(try option(#"["off","low","high"]"#))
  #expect(draft.thinking == .high)
  draft.choose(try option(#"["off","low"]"#))
  #expect(draft.thinking == .off)
}

@Test func readsAndWritesReuseChatAndWhetherItRunsInAVm() throws {
  let reused = try cron(
    #","schedule":{"kind":"weekly","days":[1],"times":["07:00"]},"reuseChat":"unresolved","inVm":true"#)
  var draft = CronDraft(reused)

  #expect(draft.reuseChat == .unresolved)
  #expect(draft.inVm == true)
  #expect(draft.body(for: reused)["reuseChat"] == .string("unresolved"))
  #expect(draft.body(for: reused)["inVm"] == .bool(true))

  draft.reuseChat = .today
  #expect(draft.body(for: reused)["reuseChat"] == .string("today"))

  draft.reuseChat = .new
  draft.inVm = false

  let changed = draft.body(for: reused)

  #expect(changed["reuseChat"] == nil)
  #expect(changed["inVm"] == .bool(false))
}

@Test func validatesScriptTimeoutMinutesWhenScriptIsChosen() throws {
  var draft = CronDraft(try cron(#","schedule":{"kind":"weekly","days":[1],"times":["07:00"]},"script":"check.ts""#))

  draft.scriptMinutes = 0
  #expect(draft.problem() == "Use whole minutes from 1 to 60 for the script time limit.")

  draft.scriptMinutes = 61
  #expect(draft.problem() == "Use whole minutes from 1 to 60 for the script time limit.")

  draft.script = nil
  #expect(draft.problem() == nil)
}

@Test func aSecondFastClickOnATimeThatIsGoneRemovesNothing() throws {
  var draft = CronDraft(nil)

  draft.times = ["07:00", "09:00", "11:00"]

  draft.removeTime(at: 2)
  draft.removeTime(at: 2)
  #expect(draft.times == ["07:00", "09:00"])

  draft.removeTime(at: 0)
  draft.removeTime(at: 0)
  #expect(draft.times == ["09:00"])
}

@Test func aSuggestedCronIsCreatedAsItIsShown() throws {
  let briefing = try #require(CronTemplate.all.first { $0.name == "Morning briefing" })
  let body = CronDraft(briefing, discord: .channel).body(for: nil)

  #expect(briefing.summary == "Weekdays at 7:00 AM")
  #expect(body["prompt"] == .string(briefing.prompt))
  #expect(body["enabled"] == .bool(true))
  #expect(body["discord"] == .bool(true))
  #expect(
    body["schedule"]
      == .object([
        "kind": .string("weekly"), "days": .array([1, 2, 3, 4, 5].map(JSONValue.number)),
        "times": .array([.string("07:00")]),
      ]))
}

extension StubbedNetworkTests {
  @Test func aRunOutlastsItsScriptAndItsVMsBuild() async throws {
    let answer = #"{"id":"cron-1","runs":[{"at":"2026-12-29T12:00:00Z","status":"started","chat":"chat-1"}]}"#
    let vm = Contract.shared.vms.limitsMs.rebuild / 1000

    for (fields, limit) in [
      (#","scriptTimeoutMinutes":20"#, 20.0 * 60), (#","scriptTimeoutMinutes":20,"inVm":true"#, 20.0 * 60 + vm),
    ] {
      StubProtocol.handler = { _ in (200, ["Content-Type": "application/json"], answer) }
      defer { StubProtocol.handler = nil }

      let client = VisorClient(
        server: Server(origin: try #require(URL(string: "https://glados.aperture.example"))), cookie: nil,
        configuration: stubConfiguration())

      #expect(try await client.runCron(try cron(fields))?.chat == "chat-1")
      #expect(try #require(StubProtocol.seen).timeoutInterval > limit)
    }
  }
}
