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

@Test func aGoogleDescriptionLosesItsTagsAndLongOnesAreCut() throws {
  #expect(try occurrence("google", description: "<p>Bring your card</p>").prompt.hasSuffix("\nBring your card"))
  #expect(try occurrence("home", description: String(repeating: "a", count: 5000)).prompt.count < 2200)
}
