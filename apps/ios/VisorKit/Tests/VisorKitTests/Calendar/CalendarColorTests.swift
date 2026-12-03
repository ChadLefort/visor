import Testing

@testable import VisorKit

private struct ColorCase: Decodable {
  struct Expected: Decodable {
    let named: String?
    let source: String?
  }

  let name: String
  let key: String
  let color: String?
  let style: CalendarInfo.Style?
  let expected: Expected
}

private struct ColorFixture: Decodable {
  struct Look: Decodable {
    let name: String
    let theme: String
    let named: String
    let hex: String
  }

  let calendars: [ColorCase]
  let looks: [Look]
}

private struct ReadableCase: Decodable {
  let name: String
  let theme: String
  let color: String
  let readable: String
}

@Test func aCalendarTakesTheColourTheWebGivesIt() throws {
  let cases = try (sharedFixture("packages/shared/src/calendar/calendar-colors.fixtures.json") as ColorFixture)
    .calendars

  try #require(!cases.isEmpty)

  for item in cases {
    let expected: CalendarTint = item.expected.named.map(CalendarTint.named) ?? .source(item.expected.source ?? "")

    #expect(CalendarTint.of(key: item.key, color: item.color, style: item.style) == expected, "\(item.name)")
  }
}

@Test func aCalendarColourDrawsAsTheWebDrawsIt() throws {
  let looks = try (sharedFixture("packages/shared/src/calendar/calendar-colors.fixtures.json") as ColorFixture).looks

  try #require(!looks.isEmpty)

  for look in looks {
    let theme = try #require(VisorTheme.builtIn.first { $0.id == look.theme })

    #expect(theme.calendar(.named(look.named)) == look.hex, "\(look.name)")
  }
}

@Test func aColourReadsOnTheThemeAsOnTheWeb() throws {
  struct Fixture: Decodable { let readable: [ReadableCase] }

  let cases = try (sharedFixture("packages/shared/src/appearance/ink.fixtures.json") as Fixture).readable

  try #require(!cases.isEmpty)

  for item in cases {
    let theme = try #require(VisorTheme.builtIn.first { $0.id == item.theme })

    #expect(theme.readable(item.color) == item.readable, "\(item.name)")
  }
}
