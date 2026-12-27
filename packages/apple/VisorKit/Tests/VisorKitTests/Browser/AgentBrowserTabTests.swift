import Testing

@testable import VisorKit

struct AgentBrowserTabTests {
  @Test func aTabOpenedFromAnotherIsNumberedInTheSameBrowser() throws {
    let browser = "3f0c1d2e-0000-4000-8000-00000000abcd"
    let first = AgentBrowserTab.opened(from: browser)
    let pattern = try Regex("^\(browser)-[0-9a-f]{8}$")

    #expect(first.wholeMatch(of: pattern) != nil)
    #expect(AgentBrowserTab.opened(from: first).wholeMatch(of: pattern) != nil)
    #expect(AgentBrowserTab.opened(from: first) != first)
  }
}
