import Foundation
import Testing

@testable import VisorKit

private func occurrence(_ source: String, description: String) throws -> Occurrence {
  let json = """
    {"events":[],"\(source == "home" ? "google" : "home")":[],"\(source)":[{"id":"e","calendar":{"id":"c","name":"Family"},"title":"Dentist",
    "location":"Main St","description":"\(description)",
    "time":{"kind":"all-day","startDate":"2026-11-05","endDate":"2026-11-06"}}]}
    """

  return try #require(
    try Occurrence.all(JSONDecoder().decode(CalendarSources.self, from: Data(json.utf8))).first)
}

@Test func aChatAboutSomeoneElsesEventStartsWithWhatItSays() throws {
  let prompt = try occurrence("home", description: " Bring <the> card ").prompt.split(
    separator: "\n", omittingEmptySubsequences: false)

  #expect(prompt.prefix(3) == ["Help me with this event from my Family calendar:", "", "Dentist"])
  #expect(prompt[3].contains("all day"))
  #expect(prompt.suffix(2) == ["Main St", "Bring <the> card"])
}

@Test func aGoogleDescriptionLosesItsTags() throws {
  #expect(try occurrence("google", description: "<p>Bring your card</p>").prompt.hasSuffix("\nBring your card"))
}

private struct EventPromptCase: Decodable, Sendable, CustomTestStringConvertible {
  let name: String
  let calendar: String
  let title: String
  let when: String?
  let location: String?
  let notes: String?
  let prompt: String

  var testDescription: String { name }
}

@Test(
  arguments: try sharedFixture("packages/shared/src/calendar/event-prompt.fixtures.json", as: [EventPromptCase].self))
private func asksAboutAnEventAsTheWebDoes(_ test: EventPromptCase) {
  #expect(
    Contract.shared.eventPrompt.text(
      calendar: test.calendar, title: test.title, when: test.when, location: test.location, notes: test.notes)
      == test.prompt)
}
