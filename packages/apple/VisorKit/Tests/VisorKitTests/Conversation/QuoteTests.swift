import Testing

@testable import VisorKit

private struct QuoteCases: Decodable {
  struct Kept: Decodable {
    let text: String
    let kept: String?
  }

  struct Message: Decodable {
    let quote: String
    let content: String
    let message: String
  }

  let kept: [Kept]
  let messages: [Message]
}

struct QuoteTests {
  private let cases: QuoteCases

  init() throws { cases = try sharedFixture("packages/shared/src/composer/quote.fixtures.json") }

  @Test func keepsTheTrimmedReplyAsTheWebDoes() {
    for item in cases.kept { #expect(Quote.kept(item.text) == item.kept, "\(item.text)") }
  }

  @Test func quotesEachLineAboveTheMessageAsTheWebDoes() {
    for item in cases.messages { #expect(Quote.message(item.quote, item.content) == item.message) }
  }

  @Test func cutsALongQuoteAtTheSharedLimit() {
    let limit = ServerLimits.server.quote

    #expect(Quote.kept(String(repeating: "a", count: limit + 50))?.count == limit)
  }
}
