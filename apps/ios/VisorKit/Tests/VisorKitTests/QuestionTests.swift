import Foundation
import Testing

@testable import VisorKit

/// The transcripts `apps/app/src/web/conversation/presentation.test.ts` reads too.
private struct QuestionCase: Decodable, Sendable, CustomTestStringConvertible {
  let name: String
  let messages: [Message]
  let question: Question?
  let replies: SuggestedReplies?

  var testDescription: String { name }
}

@Test(arguments: try sharedFixture("apps/app/src/web/conversation/presentation.fixtures.json", as: [QuestionCase].self))
private func readsLikeTheWeb(_ item: QuestionCase) {
  #expect(Message.openQuestion(item.messages) == item.question)
  #expect(Message.suggestedReplies(item.messages) == item.replies)
}
