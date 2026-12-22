import Foundation
import Testing

@testable import VisorKit

@Test func mentionQueryFindsAtCaretInMiddleOfTextAndIgnoresEmails() throws {
  let query = try #require(MentionQuery.find(in: "check @app right now", selectionStart: 10))

  #expect(query == MentionQuery(from: 6, to: 10, query: "app"))

  let bracket = MentionQuery.find(in: "(@rev", selectionStart: 5)

  #expect(bracket == MentionQuery(from: 1, to: 5, query: "rev"))

  #expect(MentionQuery.find(in: "me@example.com", selectionStart: 14) == nil)
  #expect(MentionQuery.find(in: "check @app", selectionStart: 6, selectionEnd: 10) == nil)

  let replaced = MentionQuery.replace(in: "check @app right now", query: query, with: "@a/app.ts ")

  #expect(replaced.text == "check @a/app.ts  right now")
  #expect(replaced.cursor == 16)
}

@Test func fileMentionsFilterToProseAndRespectRanking() {
  let files = [
    FileMention(folder: "/repo", path: "a/app.ts"),
    FileMention(folder: "/repo", path: "b/other.ts"),
  ]
  let kept = MentionQuery.mentionedFiles(in: "read @a/app.ts and `@b/other.ts`", from: files)

  #expect(kept == [FileMention(folder: "/repo", path: "a/app.ts")])

  let ranked = MentionQuery.rankFiles(query: "app", paths: ["z/my-app.ts", "src/app.ts", "app"])

  #expect(ranked == ["app", "src/app.ts", "z/my-app.ts"])
  #expect(ServerLimits.server.fileMentions > 0)
  #expect(!MentionRules.shared.workflowPrefix.isEmpty)
  #expect(!MentionRules.shared.councilPrefix.isEmpty)
  #expect(!MentionRules.shared.agentPrefix.isEmpty)
}
