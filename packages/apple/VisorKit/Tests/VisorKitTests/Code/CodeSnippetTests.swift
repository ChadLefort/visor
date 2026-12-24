import Foundation
import Testing

@testable import VisorKit

private func snippet(_ line: Int, _ text: String = "const a = 1;") throws -> CodeSnippet {
  let raw: JSONValue = .object([
    "folder": .string("/repo"), "id": .string(UUID().uuidString), "label": .string("a.ts:\(line)"),
    "text": .string(text), "content": .string("`a.ts:\(line)` \(text)"),
  ])

  return try JSONDecoder().decode(CodeSnippet.self, from: JSONEncoder().encode(raw))
}

@Test func takingTheSameLinesAgainMovesThemToTheEnd() throws {
  let waiting = try [snippet(1), snippet(2), snippet(1)].reduce([]) { $0.adding($1) }

  #expect(waiting.map(\.label) == ["a.ts:2", "a.ts:1"])
}

@Test func theOldestLinesMakeRoomPastTheLimit() throws {
  let most = ServerLimits.server.snippets
  let waiting = try (1...most + 2).map { try snippet($0) }.reduce([]) { $0.adding($1) }

  #expect(waiting.count == most)
  #expect(waiting.first?.label == "a.ts:3")
}

@Test func theLinesGoAfterWhatWasTyped() throws {
  #expect(try [snippet(1)].message(after: "Why?") == "Why?\n\n`a.ts:1` const a = 1;")
  #expect(try [snippet(1)].message(after: "") == "`a.ts:1` const a = 1;")
  #expect([CodeSnippet]().message(after: "Hi") == "Hi")
}
