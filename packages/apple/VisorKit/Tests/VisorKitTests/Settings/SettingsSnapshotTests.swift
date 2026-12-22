import Foundation
import Testing

@testable import VisorKit

@Test func readsWhetherSavedSettingsWaitForARestart() throws {
  let snapshot: SettingsSnapshot = try fixture("jira-settings.json")

  #expect(snapshot.restartRequired == false)
}

@Test func savesOnlyTheSettingsAndTheirRevision() throws {
  let update = SettingsUpdate(settings: ["jiraEnabled": .bool(false)], revision: 3)
  let body = try #require(JSONSerialization.jsonObject(with: JSONEncoder().encode(update)) as? [String: Any])

  #expect(body.keys.sorted() == ["revision", "settings"])
}
