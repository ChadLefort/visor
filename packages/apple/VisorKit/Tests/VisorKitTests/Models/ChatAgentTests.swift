import Foundation
import Testing

@testable import VisorKit

struct ChatAgentTests {
  @Test func readsWhatANewChatStartsWith() throws {
    let restore = try #require(ChatAgentService.defaults.restore)
    let answer = Data(
      #"""
      {"settings":{"provider":"aperture","modelId":"cake","thinkingLevel":"medium","fast":true},
      "usage":{"state":"ready","stale":false,
      "meters":[{"label":"5-hour limit","kind":"window","windowMinutes":300,"percentage":38}]}}
      """#.utf8)
    let agent = try restore(answer)

    #expect(
      agent.settings == AgentSettings(provider: "aperture", modelId: "cake", thinkingLevel: .medium, fast: true))
    #expect(agent.usage?.meters.first?.window == .clock)
  }

  @Test func savingSettingsReadsItAgain() {
    #expect(SettingsService.change([:]).invalidates == [ChatAgentService.defaults.key])
  }
}
