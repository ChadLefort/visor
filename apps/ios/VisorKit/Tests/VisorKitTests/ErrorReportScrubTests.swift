import Testing

@testable import VisorKit

private struct ScrubCase: Decodable, Sendable {
  let input: String
  let output: String
}

@Test(arguments: try sharedFixture("packages/shared/src/error-report-scrub.fixtures.json", as: [ScrubCase].self))
private func scrubsAMessageAsTheWebAndTheBackendDo(_ test: ScrubCase) {
  #expect(ErrorReportScrub.message(test.input) == test.output)
}
