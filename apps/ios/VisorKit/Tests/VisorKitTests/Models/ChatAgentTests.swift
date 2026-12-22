import Foundation
import Testing

@testable import VisorKit

struct ChatAgentTests {
  @Test func readsWhatANewChatStartsWith() throws {
    let restore = try #require(ChatAgentService.defaults.restore)
    let answer = Data(
      #"{"settings":{"provider":"aperture","modelId":"cake","thinkingLevel":"medium","fast":true},"usage":{}}"#.utf8)

    #expect(
      try restore(answer) == AgentSettings(provider: "aperture", modelId: "cake", thinkingLevel: .medium, fast: true))
  }

  @Test func savingSettingsReadsItAgain() {
    #expect(SettingsService.change([:]).invalidates == [ChatAgentService.defaults.key])
    #expect(
      SettingsService.save(SettingsUpdate(settings: [:], revision: 1)).invalidates == [ChatAgentService.defaults.key])
  }
}
