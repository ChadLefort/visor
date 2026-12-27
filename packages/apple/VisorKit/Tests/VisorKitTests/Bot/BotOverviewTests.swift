import Foundation
import Testing

@testable import VisorKit

@Test func theOverviewReadsWhatTheServerSends() throws {
  let overview: BotOverview = try fixture("bot-overview.json")

  #expect(!overview.watch.isEmpty && !overview.did.isEmpty && !overview.next.isEmpty)
  #expect(overview.day.rows.allSatisfy { !$0.marks.contains { $0.state == .unknown } })
  #expect(ISO8601.date(overview.day.start) != nil && ISO8601.date(overview.day.end) != nil)
}

@Test func aRunsMarkSaysHowItEnded() throws {
  let mark = { (json: String) in try JSONDecoder().decode(CronRun.self, from: Data(json.utf8)).mark }

  #expect(try mark(#"{"at":"","status":"started"}"#) == .done)
  #expect(try mark(#"{"at":"","status":"skipped"}"#) == .quiet)
  #expect(try mark(#"{"at":"","status":"skipped","error":"Its todo is gone"}"#) == .failed)
  #expect(try mark(#"{"at":"","status":"missed"}"#) == .missed)
}
