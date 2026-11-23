import Testing

@testable import VisorKit

private struct ReadingCase: Decodable, Sendable {
  let across: Double
  let column: Int
}

@Test(arguments: try sharedFixture("packages/brand/src/reading.fixtures.json", as: [ReadingCase].self))
private func readsAcrossALineAsTheWebDoes(_ test: ReadingCase) {
  #expect(TypingPace.column(across: test.across) == test.column)
}
