import Foundation
import Testing

@testable import VisorKit

private struct KeyCases: Decodable {
  struct Problem: Decodable {
    let action: String
    let key: String
    let problem: String?
  }

  struct Clash: Decodable {
    let bindings: [String: JSONValue]
    let action: String
    let key: String
    let clashes: [String]
  }

  let problems: [Problem]
  let clashes: [Clash]
}

private func cases() throws -> KeyCases {
  try sharedFixture("packages/shared/src/navigation/keybindings.fixtures.json")
}

@Test func takesOrRefusesANewKeyAsTheDesktopDoes() throws {
  let problems = try cases().problems

  try #require(!problems.isEmpty)

  for item in problems {
    let action = try #require(KeyMap.action(item.action), "\(item.action)")

    #expect(KeyBindings.problem(action, item.key) == item.problem, "\(item.action) \(item.key)")
  }
}

@Test func findsTheClashesTheDesktopShows() throws {
  let clashes = try cases().clashes

  try #require(!clashes.isEmpty)

  for item in clashes {
    let action = try #require(KeyMap.action(item.action), "\(item.action)")
    let found = KeyBindings(saved: item.bindings).clashes(action, item.key).map(\.id)

    #expect(found == item.clashes, "\(item.action) \(item.key)")
  }
}
