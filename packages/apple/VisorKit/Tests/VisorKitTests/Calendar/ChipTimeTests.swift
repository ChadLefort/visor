import Foundation
import Testing

@testable import VisorKit

private struct ChipTimeCase: Decodable, Sendable, CustomTestStringConvertible {
  let name: String
  let at: String?
  let continues: Bool
  let timeZone: String
  let chip: String?

  var testDescription: String { name }
}

@Test(arguments: try sharedFixture("packages/shared/src/calendar/chip-time.fixtures.json", as: [ChipTimeCase].self))
private func chipsShowTheWebsShortTime(_ test: ChipTimeCase) throws {
  let iso = ISO8601DateFormatter()

  iso.formatOptions = [.withInternetDateTime, .withFractionalSeconds]

  let start = try test.at.map { try #require(iso.date(from: $0)) }
  let zone = try #require(TimeZone(identifier: test.timeZone))

  #expect(ChipTime.text(start, continues: test.continues, in: zone) == test.chip)
}
