import Foundation
import Testing

@testable import VisorKit

@Test func subagentDefinitionDecodesLookIconColorAndReplacement() throws {
  let json = """
    {
      "files": [
        {
          "scope": "global",
          "folder": "pi",
          "name": "Coder",
          "path": "/home/test/.pi/agent/agents/Coder.md",
          "writable": true,
          "text": "---\\ndescription: Builds features\\n---\\n",
          "replaces": true,
          "look": {
            "description": "Builds features",
            "icon": "e901",
            "color": "green",
            "model": "anthropic/claude-opus-5-5",
            "thinking": "high",
            "enabled": true
          }
        }
      ]
    }
    """

  let decoded = try JSONDecoder().decode(DefinitionFiles.self, from: Data(json.utf8))
  let file = try #require(decoded.files.first)

  #expect(file.name == "Coder")
  #expect(file.look?.icon == "e901")
  #expect(file.look?.color == "green")
  #expect(file.look?.thinking == "high")
  #expect(file.replaces == true)
  #expect(!file.off)
  #expect(StageAgent.tone(file.look?.color) == "green")
  #expect(MemoryBudget.projectInstructions.key == "projectInstructionsLimit")
  #expect(MemoryBudget.projectInstructions.fallback > 0)
}
