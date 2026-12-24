import Testing

@testable import VisorKit

private struct SettingsFileCase: Decodable, Sendable, CustomTestStringConvertible {
  let name: String
  let file: SettingsFile
  let problem: String?

  var testDescription: String { name }
}

@Test(
  arguments: try sharedFixture(
    "packages/shared/src/settings/settings-file.fixtures.json", as: [SettingsFileCase].self))
private func saysWhatStopsASettingsFileFromReading(_ item: SettingsFileCase) {
  #expect(item.file.trouble == item.problem)
  #expect(item.file.notice?.hasSuffix(item.problem ?? "") == (item.problem == nil ? nil : true))
}
