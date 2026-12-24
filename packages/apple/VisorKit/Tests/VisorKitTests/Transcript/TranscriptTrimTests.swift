import Testing

@testable import VisorKit

@Suite("TranscriptTrim")
struct TranscriptTrimTests {
  private let index = Dictionary(uniqueKeysWithValues: (0..<10).map { ("row\($0)", $0) })

  private func unneeded(_ built: Range<Int>, near: Range<Int>, holding: Set<String> = []) -> [String] {
    TranscriptTrim.unneeded(built.map { "row\($0)" }, at: index, near: near, holding: holding)
  }

  @Test("at the end of a chat, the rows further up go, the farthest first")
  func atTheEnd() {
    #expect(unneeded(3..<10, near: 7..<10) == ["row3", "row4", "row5", "row6"])
  }

  @Test("scrolled up, rows on both sides go")
  func scrolledUp() {
    #expect(unneeded(1..<9, near: 3..<7) == ["row1", "row8", "row2", "row7"])
  }

  @Test("a chat shorter than the screen keeps every row")
  func shortChat() {
    #expect(unneeded(0..<3, near: 0..<3).isEmpty)
  }

  @Test("a row with the focus or a selection stays, wherever it is")
  func holdsRow() {
    #expect(unneeded(3..<10, near: 7..<10, holding: ["row3"]) == ["row4", "row5", "row6"])
  }

  @Test("a row that left the chat goes first")
  func goneRow() {
    #expect(
      TranscriptTrim.unneeded(["row6", "gone"], at: index, near: 7..<10, holding: []) == ["gone", "row6"])
  }
}
