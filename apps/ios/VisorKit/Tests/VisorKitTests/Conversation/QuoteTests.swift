import Testing

@testable import VisorKit

struct QuoteTests {
  @Test func quotesEachLineAboveTheMessage() {
    #expect(Quote.message("First line\n\nSecond line", "Why?") == "> First line\n> \n> Second line\n\nWhy?")
  }

  @Test func keepsTheTrimmedReply() {
    #expect(Quote.kept("  Done.\n") == "Done.")
    #expect(Quote.kept(" \n ") == nil)
  }

  @Test func cutsALongQuote() {
    #expect(Quote.kept(String(repeating: "a", count: Quote.maxLength + 50))?.count == Quote.maxLength)
  }
}
