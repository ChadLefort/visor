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
}

@Test func aCouncilsDirectoryOverItsLimitSaysSo() throws {
  let json =
    #"{"folders":[],"files":[],"limits":[{"scope":"global","path":"/councils","problem":"Too many councils"}]}"#
  let decoded = try JSONDecoder().decode(DefinitionFiles.self, from: Data(json.utf8))

  #expect(decoded.limits?.map(\.problem) == ["Too many councils"])
}

private struct CouncilSummaryCase: Decodable {
  let name: String
  let scope: String
  let summary: String
}

@Test func summarizesACouncilAsTheWebDoes() throws {
  let path = "apps/app/src/web/settings/instructions/council-summary.fixtures.json"
  let looks = try sharedFixture(path, as: [DefinitionFile.Look].self)

  for (item, look) in zip(try sharedFixture(path, as: [CouncilSummaryCase].self), looks) {
    let file = try JSONDecoder().decode(
      DefinitionFile.self,
      from: Data(
        #"{"scope":"\#(item.scope)","folder":"visor","name":"a","path":"/a.md","writable":true,"text":""}"#.utf8))

    #expect(DefinitionKind.council.summary(file, look) == item.summary, "\(item.name)")
  }
}

@Test func saysHowADefinitionStands() throws {
  let file = try JSONDecoder().decode(
    DefinitionFile.self,
    from: Data(
      #"{"scope":"project","folder":"pi","name":"Coder","path":"/a.md","writable":true,"text":"","replaced":true}"#.utf8
    ))

  #expect(
    file.standing(nil) == [
      "A Coder in a directory above this one wins, so conversations get that one.",
      "Saving changes the file in your checkout. New worktrees get it once it's committed.",
    ])
  #expect(DefinitionKind.subagent.directoryLabel(file) == ".pi/agents")
}
