import Foundation
import Testing

@testable import VisorKit

@Test func unknownValuesFromANewerServerStillDecode() throws {
  func read<T: Decodable>(_ type: T.Type, _ json: String) throws -> T {
    try JSONDecoder().decode(type, from: Data(json.utf8))
  }

  #expect(try read([MessageRole].self, #"["user","narrator"]"#) == [.user, .system])
  #expect(try read([TicketStatus].self, #"["waiting","paused"]"#) == [.waiting, .other("paused")])
  #expect(try read(TicketKind.self, #""meeting""#) == .general)
  #expect(try read(WorkflowMode.self, #""hybrid""#) == .manual)
  #expect(try read(ThinkingLevel.self, #""ultra""#) == .other("ultra"))
  #expect(try read(GithubCheckState.self, #""stale""#) == .neutral)
  #expect(try read(PullState.self, #""draft""#) == .open)
  #expect(try read(PullReview.self, #""commented""#) == .none)
}

@Test func aThinkingLevelFromANewerServerGoesBackUnchanged() throws {
  #expect(String(decoding: try JSONEncoder().encode(ThinkingLevel.other("ultra")), as: UTF8.self) == #""ultra""#)
}

@Test func writesInstantsAsTheServerTakesThem() throws {
  let instant = try #require(ISO8601.date("2026-11-21T07:00:00Z"))

  #expect(ISO8601.string(instant) == "2026-11-21T07:00:00.000Z")
}

@Test func readsInstantsInEachShapeTheServerAndJiraWrite() {
  let instant = ISO8601.date("2026-11-21T07:00:00Z")

  #expect(instant != nil)

  for text in [
    "2026-11-21T07:00:00.000Z", "2026-11-21T08:00:00.000+01:00", "2026-11-21T01:00:00.000-0600", "2026-11-21T07:00:00",
  ] {
    #expect(ISO8601.date(text) == instant, "\(text)")
  }
}
