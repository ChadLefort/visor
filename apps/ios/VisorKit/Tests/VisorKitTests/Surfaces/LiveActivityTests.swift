import Foundation
import Testing

@testable import VisorKit

@Test func anActivitysStatusIsTheServers() throws {
  #expect(ActivityStatus(try demoTicket(["status": "running"])) == .running)
  #expect(ActivityStatus(try demoTicket(["status": "approval"])) == .approval)
  #expect(ActivityStatus(try demoTicket(["status": "blocked"])) == .blocked)
  #expect(ActivityStatus(try demoTicket(["status": "waiting", "question": "Which branch?"])) == .question)
  #expect(ActivityStatus(try demoTicket(["status": "completed", "question": NSNull()])) == .completed)
  #expect(ActivityStatus(try demoTicket(["status": "stopped", "question": NSNull()])) == .done)
}

@Test func anUnreadReplyDecodesAndReadsSo() throws {
  let decoded = try JSONDecoder().decode([ActivityStatus].self, from: Data(#"["reply"]"#.utf8))

  #expect(decoded == [.reply])
  #expect(!ActivityStatus.reply.needsOwner)
  #expect(try demoTicket(["kind": "chat", "status": "waiting", "unseenCompletion": true]).activityLine == "New reply")
  #expect(
    try demoTicket(["kind": "chat", "status": "waiting", "question": NSNull(), "unseenCompletion": NSNull()])
      .activityLine == "Replied")
}

@Test func aPushedStatusFromANewerServerStillDecodes() throws {
  let decoded = try JSONDecoder().decode([ActivityStatus].self, from: Data(#"["question","paused"]"#.utf8))

  #expect(decoded == [.question, .other("paused")])
  #expect(decoded.map(\.rawValue) == ["question", "paused"])
}

@Test func anActivitysDetailFitsWhatActivityKitTakes() throws {
  let long = String(repeating: "a", count: 500)
  let detail = try demoTicket(["status": "blocked", "blocker": long]).activityDetail

  #expect(detail.count == 200)
  #expect(detail.hasSuffix("…"))
  #expect(try demoTicket(["status": "waiting", "question": "Which branch?"]).activityDetail == "Which branch?")
}

private struct RunsCase: Decodable, Sendable, CustomTestStringConvertible {
  let name: String
  let now: String
  let tickets: [Ticket]
  let linked: [LinkedNow]?
  let agents: [AgentPaneActivity]?
  let previous: RunsActivity?
  let startedAt: [String: TimeInterval]
  let expected: RunsActivity?
  let ended: RunsActivity?

  var testDescription: String { name }
}

@Test(arguments: try sharedFixture("apps/app/src/server/push/activities.fixtures.json", as: [RunsCase].self))
private func theActivityShowsWhatTheServerPushes(_ item: RunsCase) throws {
  let now = try #require(ISO8601.date(item.now))
  let content = RunsActivity.of(
    item.tickets, linked: item.linked ?? [], agents: item.agents ?? [], previous: item.previous, now: now
  ) {
    item.startedAt[$0] ?? now.timeIntervalSince1970
  }

  #expect(content == item.expected)

  if let ended = item.ended {
    #expect(
      RunsActivity.ended(item.previous, item.tickets, linked: item.linked ?? [], agents: item.agents ?? []) == ended)
  }
}

@Test func anAgentsRowOpensItsPaneAndOffersNothingToStop() throws {
  let cases = try sharedFixture("apps/app/src/server/push/activities.fixtures.json", as: [RunsCase].self)
  let panes = cases.flatMap { $0.expected?.runs ?? [] }.filter { $0.key.hasPrefix("rex:") }

  #expect(!panes.isEmpty)

  for var run in panes {
    run.mac = "signed"

    #expect(run.pane?.session == "session:00000000-0000-4000-8000-000000000001")
    #expect(
      ["block:00000000-0000-4000-8000-000000000002", "block:00000000-0000-4000-8000-000000000003"]
        .contains(run.pane?.block ?? ""))
    #expect(run.claim == nil)
  }
}

@Test func aKeyThatOnlyLooksLikeAPanesOpensNoPane() {
  let run = { (key: String) in
    RunsActivity.Run(key: key, title: "", stage: "", stageIndex: 0, stageCount: 1, status: .running, startedAt: 0)
  }

  #expect(run("rex:block:x").pane == nil)
  #expect(run("rex:").pane == nil)
  #expect(run("TEST-1").pane == nil)
  #expect(run("rex:session:a:block:b:block:c").pane?.block == "block:b:block:c")
}

@Test func theContentEncodesAsTheServerSendsIt() throws {
  let run = RunsActivity.Run(
    key: "TEST-1", title: "Fix it", stage: "Plan", stageIndex: 0, stageCount: 4, status: .approval, startedAt: 12)
  let json = try JSONEncoder().encode(RunsActivity(runs: [run], running: 0, needs: 1, detail: "Ship it?"))
  let object = try #require(try JSONSerialization.jsonObject(with: json) as? [String: Any])
  let runs = try #require(object["runs"] as? [[String: Any]])

  #expect(runs.first?["status"] as? String == "approval")
  #expect(runs.first?["startedAt"] as? Double == 12)
  #expect(try JSONDecoder().decode(RunsActivity.self, from: json).lead == run)
}

@Test func aChatRunDecodesWithOrWithoutItsFlag() throws {
  let ticket =
    #"{"key":"TEST-1","title":"Fix it","stage":"Plan","stageIndex":0,"stageCount":4,"status":"running","startedAt":12}"#
  let chat =
    #"{"key":"chat-1","title":"Notes","stage":"Working","stageIndex":0,"stageCount":1,"status":"running","startedAt":12,"chat":true}"#
  let runs = try JSONDecoder().decode([RunsActivity.Run].self, from: Data("[\(ticket),\(chat)]".utf8))

  #expect(runs.map(\.isChat) == [false, true])
  #expect(runs.map(\.chat) == [nil, true])

  // A ticket's run leaves the flag out, as the server's does, so the two compare equal.
  let encoded = try #require(String(data: JSONEncoder().encode(runs[0]), encoding: .utf8))

  #expect(!encoded.contains("chat"))
}

@Test func theRunsWithoutARowAreCounted() {
  let run = RunsActivity.Run(
    key: "K", title: "", stage: "", stageIndex: 0, stageCount: 1, status: .running, startedAt: 0)

  #expect(RunsActivity(runs: [run, run, run], running: 4, needs: 1, detail: "").more == 2)
  #expect(RunsActivity(runs: [run], running: 1, needs: 0, detail: "").more == 0)
  #expect(RunsActivity(runs: [run, run], running: 0, needs: 0, detail: "").more == 0)
}

@Test func aRingFillsByTheStageItsIn() {
  let run = { (index: Int, count: Int) in
    RunsActivity.Run(
      key: "K", title: "", stage: "", stageIndex: index, stageCount: count, status: .running, startedAt: 0)
  }

  #expect(run(3, 8).progress == 0.5)
  #expect(run(0, 1).progress == 1)
  #expect(RunsActivity(runs: [run(0, 4), run(3, 4)], running: 2, needs: 0, detail: "").progress == 0.625)
  #expect(RunsActivity(runs: [], running: 0, needs: 0, detail: "").progress == 0)
}

private struct StatusLineCase: Decodable {
  let name: String
  let ticket: Ticket
  let line: String
}

@Test func wordsAStatusLineAsTheServerDoes() throws {
  let cases = try sharedFixture("packages/shared/src/needs-you/status-lines.fixtures.json", as: [StatusLineCase].self)

  try #require(!cases.isEmpty)

  for item in cases { #expect(item.ticket.statusLine == item.line, "\(item.name)") }
}
