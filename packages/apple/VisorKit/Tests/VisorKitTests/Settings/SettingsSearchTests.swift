import Foundation
import Testing

@testable import VisorKit

private struct SearchCase: Decodable, Sendable, CustomTestStringConvertible {
  struct Found: Decodable, Sendable {
    let section: String
    let results: [SettingsSection.Result]
  }

  let name: String
  let query: String
  let found: [Found]

  var testDescription: String { name }
}

@Test(arguments: try sharedFixture("apps/app/src/web/settings/settings-search.fixtures.json", as: [SearchCase].self))
private func settingsSearchFindsWhatTheDesktopFinds(_ test: SearchCase) {
  let found = SettingsSection.search(
    SettingsSection.shown(on: [.windowLook, .background, .permissions, .imageGeneration]), test.query)

  #expect(found.map(\.section.id) == test.found.map(\.section))
  #expect(found.map(\.results) == test.found.map(\.results))
}

@Test func aLinkToTheWebsSettingsOpensAPageItHas() {
  #expect(SettingsSection.webPath("account") == "settings/account")
  #expect(SettingsSection.webPath("authentication") == nil)
}

@Test func settingsListsTheDesktopsPagesInItsGroups() {
  let sections = SettingsSection.shown(on: [])

  #expect(sections.first?.id == "account")
  #expect(!sections.contains { $0.id == "window" })
  #expect(SettingsSection.shown(on: [.windowLook]).contains { $0.id == "window" })
  #expect(Set(sections.map(\.group)).isSubset(of: Set(SettingsSection.groups)))
  #expect(sections.first { $0.id == "github" }?.brandMark == "Brand-Github")
  #expect(SettingsSection.find("home-lab")?.brandMark == "Icon-HousePlug")
  #expect(sections.allSatisfy { $0.brandMark != nil || $0.systemImage != "gearshape" })
}
