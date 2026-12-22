import Foundation
import Testing

@testable import VisorKit

/// The transcripts `packages/shared/src/transcript/conversation-messages.test.ts` reads too.
private struct QuestionCase: Decodable, Sendable, CustomTestStringConvertible {
  let name: String
  let messages: [Message]
  let question: Question?
  let replies: SuggestedReplies?

  var testDescription: String { name }
}

@Test(
  arguments: try sharedFixture(
    "packages/shared/src/transcript/conversation-messages.fixtures.json", as: [QuestionCase].self))
private func readsLikeTheWeb(_ item: QuestionCase) {
  #expect(Message.openQuestion(item.messages) == item.question)
  #expect(Message.suggestedReplies(item.messages) == item.replies)
}
