import CoreGraphics
import Testing
import VisorKit

private let cell = CGSize(width: 8, height: 16)
private let card = CGSize(width: 160, height: 240)

@Test func aPaneWiderThanThePhoneShowsItsLeftmostColumnsAtThePhonesScale() throws {
  let preview = try #require(
    TerminalPreview(card: card, cell: cell, pane: (columns: 120, rows: 50), phoneColumns: 40, lastRow: 49))

  #expect(preview.columns == 40)
  #expect(preview.scale == 0.5)
  #expect(preview.rows == 20..<50)
  #expect(preview.top == 0)
}

@Test func aPaneNarrowerThanThePhoneFillsTheCardsWidth() throws {
  let preview = try #require(
    TerminalPreview(card: card, cell: cell, pane: (columns: 20, rows: 50), phoneColumns: 40, lastRow: 49))

  #expect(preview.columns == 20)
  #expect(preview.scale == 1)
  #expect(preview.rows == 35..<50)
}

@Test func theLastRowSitsOnTheCardsBottomEdgeAndTheTopRowIsCut() throws {
  let preview = try #require(
    TerminalPreview(
      card: CGSize(width: 160, height: 244), cell: cell, pane: (columns: 120, rows: 50), phoneColumns: 40,
      lastRow: 49))

  #expect(preview.rows == 19..<50)
  #expect(preview.top == -4)

  let early = try #require(
    TerminalPreview(
      card: CGSize(width: 160, height: 244), cell: cell, pane: (columns: 120, rows: 50), phoneColumns: 40,
      lastRow: 30))

  #expect(early.rows == 0..<31)
  #expect(early.top == -4)
}

@Test func endsAtTheLatestOutputRatherThanTheBlankRowsUnderIt() throws {
  let middle = try #require(
    TerminalPreview(card: card, cell: cell, pane: (columns: 120, rows: 50), phoneColumns: 40, lastRow: 35))
  let cleared = try #require(
    TerminalPreview(card: card, cell: cell, pane: (columns: 120, rows: 50), phoneColumns: 40, lastRow: 3))

  #expect(middle.rows == 6..<36)
  #expect(cleared.rows == 0..<30)
  #expect(cleared.top == 0)
}

@Test func aShortPaneShowsEveryRowFromTheTop() throws {
  let preview = try #require(
    TerminalPreview(card: card, cell: cell, pane: (columns: 40, rows: 10), phoneColumns: 40, lastRow: 9))

  #expect(preview.rows == 0..<10)
  #expect(preview.top == 0)
}

@Test func showsEveryColumnUntilThePhoneHasMeasuredItsOwn() throws {
  let preview = try #require(
    TerminalPreview(card: card, cell: cell, pane: (columns: 80, rows: 24), phoneColumns: nil, lastRow: 23))

  #expect(preview.columns == 80)
  #expect(preview.scale == 0.25)
}

@Test func showsNothingWithoutACardOrAScreen() {
  #expect(TerminalPreview(card: .zero, cell: cell, pane: (columns: 80, rows: 24), phoneColumns: 40, lastRow: 0) == nil)
  #expect(TerminalPreview(card: card, cell: cell, pane: (columns: 0, rows: 0), phoneColumns: 40, lastRow: 0) == nil)
}
