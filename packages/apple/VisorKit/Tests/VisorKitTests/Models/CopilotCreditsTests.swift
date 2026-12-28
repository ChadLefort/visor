import Foundation
import Testing

@testable import VisorKit

@Test func readsTheCopilotCreditsTheServerSends() throws {
  let json = """
    {"days":["2026-12-26","2026-12-27"],"models":[{"name":"GPT-6 Luna","daily":[0,40.25]}],
     "note":"40.25 credits, worth $0.40, covered by aperture's plan."}
    """
  let credits = try JSONDecoder().decode(CopilotCredits.self, from: Data(json.utf8))

  #expect(credits.models.first?.daily == [0, 40.25])
  #expect(credits.note?.hasPrefix("40.25 credits") == true)
}

@Test func readsNoCreditsBeforeAnOrganizationIsChosen() throws {
  let credits = try JSONDecoder().decode(CopilotCredits.self, from: Data(#"{"days":[],"models":[]}"#.utf8))

  #expect(credits.models.isEmpty)
  #expect(credits.note == nil)
}

@Test func asksForCreditsOnlyOnCopilotsPage() {
  #expect(UsageService.copilotCredits(for: "github-copilot", .standard) != nil)
  #expect(UsageService.copilotCredits(for: "anthropic", .standard) == nil)
}

@Test func writesCreditsAsTheWebDoes() {
  #expect(UsageLabels.credits(40.254) == "40.25")
  #expect(UsageLabels.credits(1200) == "1,200")
}
