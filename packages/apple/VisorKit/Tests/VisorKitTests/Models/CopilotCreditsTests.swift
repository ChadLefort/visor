import Foundation
import Testing

@testable import VisorKit

@Test func asksForCreditsOnlyOnCopilotsPage() {
  #expect(UsageService.copilotCredits(for: "github-copilot", .standard) != nil)
  #expect(UsageService.copilotCredits(for: "anthropic", .standard) == nil)
}

@Test func writesCreditsAsTheWebDoes() {
  #expect(UsageLabels.credits(40.254) == "40.25")
  #expect(UsageLabels.credits(1200) == "1,200")
}
