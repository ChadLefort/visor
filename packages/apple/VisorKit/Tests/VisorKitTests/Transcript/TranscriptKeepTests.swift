import Testing

@testable import VisorKit

@Suite("TranscriptKeep")
struct TranscriptKeepTests {
  private struct Kept: Hashable {
    let page: Int
    let chat: String
  }

  @Test("the third transcript to rest sends the one shown longest ago away")
  func evictsTheOldest() {
    var keep = TranscriptKeep<String>()

    #expect(keep.rest("a").isEmpty)
    #expect(keep.rest("b").isEmpty)
    #expect(keep.rest("c") == ["a"])
    #expect(keep.resting == ["b", "c"])
  }

  @Test("two pages share one limit")
  func countsAcrossPages() {
    var keep = TranscriptKeep<Kept>()

    _ = keep.rest(Kept(page: 1, chat: "a"))
    _ = keep.rest(Kept(page: 2, chat: "a"))

    #expect(keep.rest(Kept(page: 2, chat: "b")) == [Kept(page: 1, chat: "a")])
  }

  @Test("a transcript shown again no longer counts, and rests as the newest")
  func shownAgain() {
    var keep = TranscriptKeep<String>()

    for id in ["a", "b"] { _ = keep.rest(id) }

    keep.wake("a")

    #expect(keep.rest("c").isEmpty)
    #expect(keep.rest("a") == ["b"])
    #expect(keep.resting == ["c", "a"])
  }
}
