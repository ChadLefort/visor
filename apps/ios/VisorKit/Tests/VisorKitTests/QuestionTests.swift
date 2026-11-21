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

private let cases: [QuestionCase] = {
  let url = URL(fileURLWithPath: #filePath)
    .deletingLastPathComponent()
    .appending(path: "../../../../../apps/app/src/web/conversation/presentation.fixtures.json")
    .standardized

  return (try? JSONDecoder().decode([QuestionCase].self, from: Data(contentsOf: url))) ?? []
}()

@Test func questionFixturesLoad() {
  #expect(cases.count >= 10)
}

@Test(arguments: cases)
private func readsLikeTheWeb(_ item: QuestionCase) {
  #expect(Message.openQuestion(item.messages) == item.question)
  #expect(Message.suggestedReplies(item.messages) == item.replies)
}
