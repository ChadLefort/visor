import Foundation
import Testing

@testable import VisorKit

private func saved(_ text: String, error: Bool = false) throws -> SavedArtifact? {
  let messages = [
    Message(id: "c1", role: .tool, text: "", toolName: "create_artifact", toolCallId: "1", toolPhase: "call"),
    Message(
      id: "r1", role: .tool, text: text, toolName: "create_artifact", toolCallId: "1", toolPhase: "result",
      error: error),
  ]
  let items = Timeline.items(messages, tools: [])

  guard case .tool(let call) = try #require(items.first) else { return nil }

  return SavedArtifact(call)
}

@Test func readsTheArtifactACallSaved() throws {
  let artifact = try #require(
    try saved(
      #"[{"type":"text","text":"Saved artifact \"Vim · modes\" (id vim-modes, version 2). The owner can open it."}]"#
    ))

  #expect(artifact.id == "vim-modes")
  #expect(artifact.title == "Vim · modes")
  #expect(artifact.version == 2)
}

@Test func leavesOtherAnswersAsTools() throws {
  #expect(try saved("Keep an artifact under 1 MB.", error: true) == nil)
  #expect(try saved("Couldn't read the file.") == nil)
}

@Test func readsArtifactsOfAKindItDoesNotKnow() throws {
  let artifact = try JSONDecoder().decode(
    ArtifactSummary.self,
    from: Data(
      #"{"id":"flow","title":"Flow","kind":"slides","versions":[2,1],"updatedAt":"2026-10-21T00:00:00.000Z","bytes":1}"#
        .utf8))

  #expect(artifact.kind == .other)
  #expect(artifact.kindLabel == "Artifact")
  #expect(
    VisorClient.artifactPath("PROJ 1", artifact.id, version: 1) == "/api/tickets/PROJ%201/artifacts/flow?version=1")
}
