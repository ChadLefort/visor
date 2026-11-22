import Testing

@testable import VisorKit

private struct GreetingCase: Decodable, Sendable {
  let hour: Int
  let part: String
}

@Test(arguments: try sharedFixture("packages/shared/src/greeting.fixtures.json", as: [GreetingCase].self))
private func greetsTheHourAsTheWebDoes(_ test: GreetingCase) {
  #expect(Greeting.dayPart(test.hour) == test.part)
}
