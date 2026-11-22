import Foundation
import Testing

@testable import VisorKit

private func model(_ levels: [String]) throws -> ModelOption {
  let json = #"{"provider":"anthropic","id":"claude","name":"Claude","thinkingLevels":"# + "\(levels)" + "}"

  return try JSONDecoder().decode(ModelOption.self, from: Data(json.utf8))
}

@Test func keepsTheThinkingLevelAModelOffers() throws {
  let settings = try model(["off", "medium", "high"]).settings(thinking: .high)

  #expect(settings == AgentSettings(provider: "anthropic", modelId: "claude", thinkingLevel: .high))
}

@Test func takesAModelsFirstThinkingLevelForOneItDoesntOffer() throws {
  #expect(try model(["medium", "high"]).settings(thinking: .off).thinkingLevel == .medium)
  #expect(try model([]).settings(thinking: .high).thinkingLevel == .off)
}
