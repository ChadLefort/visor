import Foundation
import Testing

@testable import VisorKit

private struct SettingsCase: Decodable, Sendable, CustomTestStringConvertible {
  let name: String
  let thinkingLevels: [String]
  let asked: String
  let chosen: String?

  var testDescription: String { name }
}

@Test(arguments: try sharedFixture("packages/shared/src/models/model-settings.fixtures.json", as: [SettingsCase].self))
private func picksTheThinkingLevelAsTheWebDoes(_ test: SettingsCase) throws {
  let json = try JSONSerialization.data(withJSONObject: [
    "provider": "anthropic", "id": "claude", "name": "Claude", "thinkingLevels": test.thinkingLevels,
  ])
  let model = try JSONDecoder().decode(ModelOption.self, from: json)
  let settings = model.settings(thinking: try #require(ThinkingLevel(rawValue: test.asked)))

  #expect(settings?.thinkingLevel.rawValue == test.chosen)
}
