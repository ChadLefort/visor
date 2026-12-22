import Testing

@testable import VisorKit

private struct ScrubCase: Decodable, Sendable {
  let input: String
  let output: String
}

@Test(
  arguments: try sharedFixture(
    "packages/shared/src/error-reports/error-report-scrub.fixtures.json", as: [ScrubCase].self))
private func scrubsAMessageAsTheWebAndTheBackendDo(_ test: ScrubCase) {
  #expect(ErrorReportScrub.message(test.input) == test.output)
}

@Test func keepsOnlyTheContextsWebAndBackendReportsKeep() {
  let kept = ErrorReportScrub.contexts(["os": 1, "trace": 2, "device": 3, "app": 4, "culture": 5])

  #expect(Set(kept.keys) == ["os", "trace"])
}

@Test func namesTheVariableThatKeepsReportsOff() {
  #expect(ErrorReportFacts.shared.blocked(by: "DO_NOT_TRACK").hasPrefix("DO_NOT_TRACK is set"))
}
