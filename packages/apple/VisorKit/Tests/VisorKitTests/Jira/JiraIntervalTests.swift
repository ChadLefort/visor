import Testing

@testable import VisorKit

@Test(arguments: [(15_000, "15 sec"), (60_000, "1 min"), (90_000, "90 sec"), (300_000, "5 min")])
func saysHowOftenJiraIsChecked(_ ms: Int, _ label: String) {
  #expect(JiraInterval.label(ms: ms) == label)
}
