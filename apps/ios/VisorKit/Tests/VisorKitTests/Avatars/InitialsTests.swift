import Testing

@testable import VisorKit

private struct InitialsCase: Decodable, Sendable {
  let name: String
  let initials: String
}

@Test(arguments: try sharedFixture("packages/shared/src/avatars/initials.fixtures.json", as: [InitialsCase].self))
private func takesInitialsAsTheWebDoes(_ test: InitialsCase) {
  #expect(Initials.of(test.name) == test.initials)
}
