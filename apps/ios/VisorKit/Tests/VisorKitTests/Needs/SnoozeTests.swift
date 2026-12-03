import Foundation
import Testing

@testable import VisorKit

private struct SnoozeCase: Decodable, Sendable, CustomTestStringConvertible {
  let name: String
  let timeZone: String
  let now: String
  let preset: String
  let until: String

  var testDescription: String { name }
}

@Test(arguments: try sharedFixture("packages/shared/src/notifications/snooze.fixtures.json", as: [SnoozeCase].self))
private func snoozesUntilWhatTheWebDoes(_ test: SnoozeCase) throws {
  var calendar = Calendar(identifier: .gregorian)

  calendar.timeZone = try #require(TimeZone(identifier: test.timeZone))

  let iso = ISO8601DateFormatter()

  iso.formatOptions = [.withInternetDateTime, .withFractionalSeconds]

  let now = try #require(ISO8601DateFormatter().date(from: test.now))
  let preset = try #require(SnoozePreset.all.first { $0.id == test.preset })

  #expect(preset.until(from: now, calendar: calendar) == iso.date(from: test.until))
}
