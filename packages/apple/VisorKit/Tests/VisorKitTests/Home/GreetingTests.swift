import Testing

@testable import VisorKit

private struct GreetingCase: Decodable, Sendable {
  let hour: Int
  let weekday: Int
  let name: String?
  let roll: Double
  let text: String
}

@Test(arguments: try sharedFixture("packages/shared/src/home/greeting.fixtures.json", as: [GreetingCase].self))
private func greetsAsTheWebDoes(_ test: GreetingCase) {
  #expect(Greeting.line(hour: test.hour, weekday: test.weekday, name: test.name, roll: test.roll) == test.text)
}
