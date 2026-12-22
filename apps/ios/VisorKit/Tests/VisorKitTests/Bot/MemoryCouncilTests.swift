import Foundation
import Testing

@testable import VisorKit

private func decoded<T: Decodable>(_ type: T.Type, _ json: String) throws -> T {
  try JSONDecoder().decode(type, from: Data(json.utf8))
}

private let overview = """
  {"enabled":true,"folder":"/m","memories":[{"id":"/code/app","kind":"project","name":"app","file":"/m/app.md",
  "limit":2000,"enabled":true,"entries":[{"text":"Two","verdict":"outdated","reason":"Gone","flagged":true},
  {"text":"One","flagged":false},{"text":"Three","verdict":"repeated","kept":true,"flagged":false},
  {"text":"Four","verdict":"later","flagged":false}]}],
  "review":{"settings":{"enabled":false,"time":"03:00","timeZone":"UTC","model":{"model":"a/b","thinking":"low"}},
  "running":true,"recheckMs":3000,"runs":[],"status":["Next review tomorrow at 03:00."]}}
  """

@Test func narrowsMemoryEntriesToTheFlaggedOnes() throws {
  let memory = try #require(try decoded(MemoryOverview.self, overview).memory("/code/app"))

  #expect(memory.shown(flaggedOnly: false).map(\.text) == ["Two", "One", "Three", "Four"])
  #expect(memory.shown(flaggedOnly: true).map(\.text) == ["Two"])
  #expect(memory.entries.last?.verdict == .other)
}

@Test func countsAMemorysSizeAsTheServerDoes() throws {
  let memory = try #require(try decoded(MemoryOverview.self, overview).memory("/code/app"))
  let emoji = try decoded(
    MemorySummary.self,
    #"{"id":"user","kind":"bot","name":"You","file":"/m/USER.md","limit":4,"enabled":true,"entries":[{"text":"a😀","flagged":false},{"text":"b","flagged":false}]}"#
  )

  #expect(memory.used == 21)
  #expect(!memory.nearlyFull)
  #expect(memory.size == "21 of \(2000.formatted()) characters")
  #expect(emoji.used == 6)
  #expect(emoji.nearlyFull)
  #expect(emoji.size == "6 of 4 characters, over budget")
}

@Test func savesTheReviewWithWhatThePhoneDoesNotEdit() throws {
  let review = try decoded(MemoryOverview.self, overview).review

  #expect(review.days == Set(0..<7))

  let everyDay = review.changed(enabled: true, time: "04:30", days: Set(0..<7), timeZone: "Europe/Paris")

  #expect(everyDay["days"] == .array((0..<7).map { .number(Double($0)) }))
  #expect(everyDay["model"] == review.settings["model"])
  #expect(everyDay["timeZone"] == .string("Europe/Paris"))

  let weekdays = review.changed(enabled: true, time: "04:30", days: [5, 1, 3], timeZone: "UTC")

  #expect(weekdays["days"] == .array([.number(1), .number(3), .number(5)]))
}

private let council = """
  {"proposal":{"id":"p1","council":"co-review","path":"/c.md","request":"Look",
  "lineup":{"mode":"review","workers":[{"id":"w1","count":2},{"id":"w2","count":1}],
  "reviewers":[{"id":"r1","count":1}],"digest":true},"problems":[]},
  "runs":[{"id":"run1","council":"co-build","request":"Fix","mode":"changes","phase":"reviewers","startedAt":1,
  "members":[{"role":"worker","number":1,"slot":"w1","state":"done","diff":{"added":3,"removed":1,"files":2}},
  {"role":"worker","number":2,"slot":"w1","state":"failed","error":"Boom"},
  {"role":"reviewer","number":1,"slot":"r1","state":"waiting"},
  {"role":"apply","number":1,"slot":"apply","state":"waiting","model":"anthropic/opus"}],"reviews":[]}]}
  """

@Test func readsACouncilRun() throws {
  let read = try decoded(Council.self, council)
  let run = try #require(read.runs.first)

  #expect(read.proposal?.lineup.total(.workers) == 3)
  #expect(run.working)
  #expect(run.changedWorkers.map(\.number) == [1])
  #expect(run.members.last?.label == "opus")
}

@Test func startsACouncilWithItsLineupAsRead() throws {
  let proposal = try #require(try decoded(Council.self, council).proposal)
  let sent = try JSONDecoder().decode(JSONValue.self, from: JSONEncoder().encode(proposal.lineup))
  let original = try decoded(
    JSONValue.self,
    #"{"mode":"review","workers":[{"id":"w1","count":2},{"id":"w2","count":1}],"reviewers":[{"id":"r1","count":1}],"digest":true}"#
  )

  #expect(sent == original)
  #expect(String(decoding: try JSONEncoder().encode(proposal.lineup), as: UTF8.self).contains(#""count":2"#))
}

@Test func namesAWorkerOnlyWhenApplyingOne() throws {
  let plan = String(decoding: try JSONEncoder().encode(CouncilPick(.plan, worker: 2)), as: UTF8.self)
  let worker = String(decoding: try JSONEncoder().encode(CouncilPick(.worker, worker: 2)), as: UTF8.self)

  #expect(plan == #"{"choice":"plan"}"#)
  #expect(worker.contains(#""worker":2"#))
}
