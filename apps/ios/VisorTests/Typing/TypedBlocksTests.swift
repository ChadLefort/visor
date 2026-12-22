import Testing
import VisorKit

@testable import Visor

struct TypedBlocksTests {
  private let mark = TypingUnits.cursorMark

  @Test func countsOnlyTheTextMarkdownShows() {
    let received = MarkdownBlocks.read("Some **bold** words arrive here")
    let typed = TypedBlocks.read(received, typed: "Some **bold** wo\(mark)")

    #expect(typed == [TypedBlock(block: .paragraph("Some **bold** words arrive here"), drawn: 12, cursor: true)])
  }

  @Test func drawsBlocksTypedPastWholeAndHidesOnesNotStarted() {
    let received = MarkdownBlocks.read("First part.\n\nSecond part arrives.\n\nThird part.")
    let typed = TypedBlocks.read(received, typed: "First part.\n\nSec\(mark)")

    #expect(
      typed == [
        TypedBlock(block: .paragraph("First part."), drawn: nil, cursor: false),
        TypedBlock(block: .paragraph("Second part arrives."), drawn: 3, cursor: true),
      ])
  }

  @Test func showsTypedListItemsAndCutsTheLast() throws {
    let received = MarkdownBlocks.read("- one\n- two three\n- four")
    let typed = TypedBlocks.read(received, typed: "- one\n- two th\(mark)")

    try #require(typed.count == 1)
    guard case .list(let items) = typed[0].block else {
      Issue.record("Expected a list, read \(typed[0].block)")

      return
    }

    #expect(items.map(\.text) == ["one", "two three"])
    #expect(typed[0].drawn == 6)
    #expect(typed[0].cursor)
  }

  @Test func showsTypedTableRowsWhole() {
    let received = MarkdownBlocks.read("| a | b |\n|---|---|\n| 1 | 2 |\n| 3 | 4 |\n| 5 | 6 |")
    let typed = TypedBlocks.read(received, typed: "| a | b |\n|---|---|\n| 1 | 2 |\n| 3")

    #expect(
      typed == [
        TypedBlock(
          block: .table([["a", "b"], ["1", "2"], ["3", "4"]], [.leading, .leading]), drawn: nil, cursor: false)
      ])
  }
}
