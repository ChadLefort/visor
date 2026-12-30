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

@Test func aKeyThatStartsAnotherIsLabelledOnBoth() {
  let labels = KeyBindings(saved: ["nav.down": .array([.string("g")])]).clashLabels

  #expect(labels["nav.down"] == KeyMap.action("nav.first").map { [$0.label] })
  #expect(labels["nav.first"] == KeyMap.action("nav.down").map { [$0.label] })
}

@Test func puttingAKeyBackSavesNothing() throws {
  let close = try #require(KeyMap.action("panes.close"))
  let changed = KeyBindings(saved: [:]).setting(close, to: ["Mod+Alt+w"])

  #expect(changed != KeyBindings(saved: [:]))
  #expect(changed.setting(close, to: close.keys) == KeyBindings(saved: [:]))
}

@Test func theMacNamesAndOffersTheKeysItAnswers() throws {
  let terminal = try #require(KeyMap.action("app.terminal"))
  let leader = try #require(KeyMap.action("leader.terminal"))
  let tab = try #require(KeyMap.action("panes.new-tab"))

  #expect(terminal.label == "Open terminal")
  #expect(leader.label == "Open terminal")
  #expect(!KeyBindings.needsCodeTerminal(terminal))
  #expect(!KeyBindings.needsCodeTerminal(leader))
  #expect(Set(terminal.keys).isDisjoint(with: tab.keys))
  #expect(KeyMap.action("app.dictate")?.label == "Dictate")
}
