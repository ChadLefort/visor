import Foundation
import GhosttyVt
import Testing

@testable import TerminalCore

private let escape: UInt8 = 0x1B

@MainActor @Test func readsWhatAProgramPrints() throws {
  let terminal = try Terminal(columns: 20, rows: 4)

  terminal.write("hello\r\n\u{1B}[1;32mgreen\u{1B}[0m")

  #expect(terminal.text() == "hello\ngreen")

  let frame = terminal.frame()

  #expect(frame.columns == 20)
  #expect(frame.rows.count == 4)
  #expect(frame.rows[1][0].text == "g")
  #expect(frame.rows[1][0].bold)
  #expect(frame.rows[1][0].foreground != nil)
  #expect(frame.rows[0][0].foreground == nil)
  #expect(frame.cursor?.row == 1)
  #expect(frame.cursor?.column == 5)
}

@MainActor @Test func encodesKeysInTheProgramsModes() throws {
  let terminal = try Terminal(columns: 20, rows: 4)

  #expect(terminal.encode(.character("c"), modifiers: .control) == [0x03])
  #expect(terminal.encode(.enter) == [0x0D])
  #expect(terminal.encode(.tab) == [0x09])
  #expect(terminal.encode(.escape) == [escape])
  #expect(terminal.encode(.up) == [escape] + Array("[A".utf8))
  #expect(terminal.encode(.character("b"), modifiers: .alt) == [escape] + Array("b".utf8))
  #expect(terminal.encode(.character("|")) == Array("|".utf8))

  // Programs like vim turn on application cursor keys.
  terminal.write("\u{1B}[?1h")

  #expect(terminal.encode(.up) == [escape] + Array("OA".utf8))
}

@MainActor @Test func newlineSendsShiftEnterWithKittyKeyboardAndAltEnterOtherwise() throws {
  let terminal = try Terminal(columns: 20, rows: 4)

  #expect(terminal.newline() == [escape, 0x0D])

  terminal.write("\u{1B}[>1u")
  #expect(terminal.newline() == [escape] + Array("[13;2u".utf8))

  terminal.write("\u{1B}[<u")
  #expect(terminal.newline() == [escape, 0x0D])
}

@MainActor @Test func pastesBracketedWhenTheProgramAsks() throws {
  let terminal = try Terminal(columns: 20, rows: 4)

  #expect(terminal.paste("ls\nexit") == Array("ls\rexit".utf8))

  terminal.write("\u{1B}[?2004h")

  #expect(terminal.paste("ls\n") == Array("\u{1B}[200~ls\n\u{1B}[201~".utf8))
}

@MainActor @Test func answersQueriesThroughReply() throws {
  let terminal = try Terminal(columns: 20, rows: 4)
  var replies: [[UInt8]] = []

  terminal.reply = { replies.append($0) }
  terminal.write("ab\u{1B}[6n")

  #expect(replies == [Array("\u{1B}[1;3R".utf8)])
}

@MainActor @Test func restoresASnapshotAndFindsItsEnd() throws {
  let original = try Terminal(columns: 30, rows: 5)

  original.write("restored line\r\n")

  var pointer: UnsafeMutablePointer<UInt8>?
  var length = 0

  try #require(ghostty_snapshot_encode_alloc(original.handle, nil, &pointer, &length) == GHOSTTY_SUCCESS)

  let snapshot = Array(UnsafeBufferPointer(start: try #require(pointer), count: length))

  ghostty_free(nil, pointer, length)

  let stream = snapshot + Array("after".utf8)
  let (terminal, end) = try Terminal.restore(snapshot: stream)

  #expect(end == snapshot.count)

  terminal.write(stream[end...])

  #expect(terminal.text() == "restored line\nafter")
  #expect(terminal.frame().columns == 30)
}

@MainActor @Test func refusesBytesThatArentASnapshot() {
  #expect(throws: TerminalError.self) { try Terminal.restore(snapshot: Array("plain text".utf8)) }
}

@MainActor @Test func copiesTheSelection() throws {
  let terminal = try Terminal(columns: 20, rows: 4)

  terminal.write("first\r\nsecond line")
  terminal.select(from: (0, 1), to: (5, 1))

  #expect(terminal.selectedText() == "second")
  #expect(terminal.frame().rows[1][0].selected)

  terminal.clearSelection()

  #expect(terminal.selectedText() == nil)
}

@MainActor @Test func drawsWithThePaletteItWasGiven() throws {
  let terminal = try Terminal(columns: 10, rows: 2)
  let red = TerminalColor(red: 255, green: 0, blue: 0)
  let ansi = (0..<16).map { _ in TerminalColor(red: 1, green: 2, blue: 3) }

  terminal.setPalette(
    TerminalPalette(
      foreground: TerminalColor(red: 236, green: 236, blue: 236), background: red, cursor: red, ansi: ansi))
  terminal.write("\u{1B}[31mx")

  let frame = terminal.frame()

  #expect(frame.background == red)
  #expect(frame.rows[0][0].foreground == TerminalColor(red: 1, green: 2, blue: 3))
}

@MainActor @Test func scrollsBackAndReturns() throws {
  let terminal = try Terminal(columns: 10, rows: 2)

  terminal.write("line")
  #expect(!terminal.hasRowsAbove)

  for line in 0..<10 { terminal.write("line \(line)\r\n") }

  #expect(terminal.atBottom)
  #expect(terminal.hasRowsAbove)

  terminal.scroll(by: -3)

  #expect(!terminal.atBottom)

  terminal.scrollToBottom()

  #expect(terminal.atBottom)
}

@MainActor @Test func aProgramThatScrollsItselfGetsTheScroll() throws {
  let terminal = try Terminal(columns: 10, rows: 4)

  #expect(terminal.wheel(rows: -1, column: 0, row: 0).isEmpty)

  terminal.write("\u{1B}[?1049h")

  #expect(terminal.wheel(rows: 2, column: 0, row: 0) == Array("\u{1B}[B\u{1B}[B".utf8))

  terminal.write("\u{1B}[?1000h\u{1B}[?1006h")

  #expect(terminal.wheel(rows: -1, column: 2, row: 1) == Array("\u{1B}[<64;3;2M".utf8))
  #expect(terminal.wheel(rows: 1, column: 2, row: 1) == Array("\u{1B}[<65;3;2M".utf8))
}

@MainActor @Test func clicksReachOnlyAProgramThatTracksTheMouse() throws {
  let terminal = try Terminal(columns: 10, rows: 4)

  #expect(terminal.click(column: 2, row: 1).isEmpty)

  terminal.write("\u{1B}[?1000h\u{1B}[?1006h")

  #expect(terminal.click(column: 2, row: 1) == Array("\u{1B}[<0;3;2M\u{1B}[<0;3;2m".utf8))
}

extension Terminal {
  fileprivate func link(column: Int, row: Int, files: Set<String> = []) -> TerminalTextLink? {
    link(column: column, row: row) { files.contains($0) ? URL(filePath: "/found") : nil }
  }
}

@MainActor @Test func findsAWebAddressInTheText() throws {
  let terminal = try Terminal(columns: 70, rows: 4)

  terminal.write("│(see https://example.com/a_(b)).│ 日本 `http://localhost:5173/x`\r\nftp://example.com")

  #expect(terminal.link(column: 6, row: 0)?.url == URL(string: "https://example.com/a_(b)"))
  #expect(terminal.link(column: 6, row: 0)?.spans == [.init(row: 0, columns: 6..<31)])
  #expect(terminal.link(column: 45, row: 0)?.url == URL(string: "http://localhost:5173/x"))
  #expect(terminal.link(column: 3, row: 0) == nil)
  #expect(terminal.link(column: 8, row: 1) == nil)
}

@MainActor @Test(.timeLimit(.minutes(1))) func findsAnAddressWithALongRunOfDotsAfterIt() throws {
  let terminal = try Terminal(columns: 200, rows: 1)

  terminal.write("get https://example.com/a" + String(repeating: ".", count: 100) + " done")

  #expect(terminal.link(column: 6, row: 0)?.url == URL(string: "https://example.com/a"))
}

@MainActor @Test func findsAnAddressThatWrapsAboveTheRowsShown() throws {
  let terminal = try Terminal(columns: 10, rows: 2)
  let wrapped = URL(string: "https://example.com/long")

  terminal.write("https://example.com/long go")

  #expect(terminal.link(column: 1, row: 1)?.url == wrapped)
  #expect(terminal.link(column: 1, row: 1)?.spans.last == .init(row: 1, columns: 0..<4))
  #expect(terminal.link(column: 5, row: 1) == nil)
}

@MainActor
@Test(arguments: [
  "src/app.ts", "/tmp/shot.png", "~/notes.md", "README.md", "../lib/a-b_c.swift", "src/app.ts:42", "src/app.ts:42:7",
  #"My\ Files/a.txt"#, "app/[id]/(group)/page.tsx", "日本/メモ.txt",
])
func findsTheFileAPathNames(_ path: String) throws {
  let terminal = try Terminal(columns: 60, rows: 1)

  terminal.write("│ (\(path)). gone.txt")

  let link = try #require(terminal.link(column: 4, row: 0, files: [path]))

  #expect(link.text == "/found")
  #expect(link.spans.first?.columns.lowerBound == 3)
  #expect(terminal.link(column: 1, row: 0, files: [path]) == nil)
  #expect(terminal.link(column: 4, row: 0) == nil)
}

@MainActor @Test func followsWhatIsBehindLinkedText() throws {
  let terminal = try Terminal(columns: 20, rows: 4)
  let linked = { (address: String, text: String) in "\u{1B}]8;;\(address)\u{1B}\\\(text)\u{1B}]8;;\u{1B}\\" }

  terminal.write(linked("https://example.com/pull/7", "pull") + " or " + linked("file:///a%20b", "file") + "\r\n")
  terminal.write("  " + linked("https://example.com/pull/7", "seven") + " " + linked("ssh://example.com", "host"))

  let link = try #require(terminal.link(column: 1, row: 0))

  #expect(link.url == URL(string: "https://example.com/pull/7"))
  #expect(link.spans == [.init(row: 0, columns: 0..<4), .init(row: 1, columns: 2..<7)])
  #expect(terminal.link(column: 4, row: 1) == link)
  #expect(terminal.link(column: 9, row: 0, files: ["/a b"])?.text == "/found")
  #expect(terminal.link(column: 9, row: 0) == nil)
  #expect(terminal.link(column: 9, row: 1) == nil)
}

@MainActor @Test func drawsEachStyleAProgramAsksFor() throws {
  let terminal = try Terminal(columns: 10, rows: 1)

  terminal.write(
    "\u{1B}[3mi\u{1B}[0m\u{1B}[2mf\u{1B}[0m\u{1B}[7mr\u{1B}[0m\u{1B}[8mh\u{1B}[0m\u{1B}[9ms\u{1B}[0m\u{1B}[4mu")

  let cells = terminal.frame().rows[0]

  #expect(cells[0].italic && !cells[0].bold)
  #expect(cells[1].faint)
  #expect(cells[2].inverse)
  #expect(cells[3].invisible)
  #expect(cells[4].strikethrough)
  #expect(cells[5].underline && !cells[5].italic)
}

@MainActor @Test func keepsTheCellSizeWhenTheMacResizesIt() throws {
  let terminal = try Terminal(columns: 10, rows: 2)

  terminal.resize(columns: 10, rows: 2, cellWidth: 9, cellHeight: 20)
  terminal.resize(columns: 20, rows: 4)

  #expect(terminal.value(GHOSTTY_TERMINAL_DATA_WIDTH_PX, as: UInt32.self) == 180)
  #expect(terminal.value(GHOSTTY_TERMINAL_DATA_HEIGHT_PX, as: UInt32.self) == 80)
}

@MainActor @Test func findsTheLowestRowInUse() throws {
  let terminal = try Terminal(columns: 20, rows: 10)

  #expect(terminal.frame().lastUsedRow == 0)

  terminal.write("one\r\ntwo\r\n\r\n\u{1B}[44m \u{1B}[0m\u{1B}[2;1H")

  #expect(terminal.frame().lastUsedRow == 3)

  terminal.write("\u{1B}[8;1H")

  #expect(terminal.frame().lastUsedRow == 7)
}

@MainActor @Test func namesTheRowsThatLookDifferent() throws {
  let terminal = try Terminal(columns: 12, rows: 6)

  for line in 0..<6 { terminal.write("row \(line)\(line < 5 ? "\r\n" : "")") }

  #expect(terminal.changedRows() == IndexSet(0..<6))
  #expect(terminal.changedRows().isEmpty)

  terminal.write("\u{1B}[2;1H*\u{1B}[6;6H")

  #expect(terminal.changedRows().contains(1))
  #expect(terminal.changedRows().isEmpty)

  terminal.write("\u{1B}[3;1H")

  #expect(terminal.changedRows() == [2, 5])

  terminal.write("!")
  _ = terminal.frame()

  #expect(terminal.changedRows() == [2])

  terminal.write("\u{1B}[6;1H\r\nnext")

  #expect(terminal.changedRows() == IndexSet(0..<6))
}

@MainActor @Test func slicesOnlyTheRequestedRowsAndPreservesOffsets() throws {
  let terminal = try Terminal(columns: 12, rows: 6)

  for line in 0..<6 { terminal.write("row \(line)\(line < 5 ? "\r\n" : "")") }
  terminal.write("\u{1B}[1;1H")

  let slice = terminal.frame(rows: 2..<5)

  #expect(terminal.gridSize == (columns: 12, rows: 6))
  #expect(slice.rowOffset == 2)
  #expect(slice.totalRows == 6)
  #expect(slice.rows.count == 3)
  #expect(slice.rows[0].prefix(5).map(\.text).joined() == "row 2")
  #expect(slice.rows[2].prefix(5).map(\.text).joined() == "row 4")
  #expect(slice.lastUsedRow == 4)
}

@MainActor @Test func holdsTheScreenUntilTheProgramHasSentItsRepaint() throws {
  let terminal = try Terminal(columns: 20, rows: 4)

  #expect(!terminal.holdsScreen)

  terminal.write("\u{1B}[?2026h\u{1B}[Hhalf")
  #expect(terminal.holdsScreen)

  terminal.write(" and half\u{1B}[?2026l")
  #expect(!terminal.holdsScreen)
  #expect(terminal.changedRows().contains(0))

  terminal.write("\u{1B}[?2026h")
  terminal.reset()
  #expect(!terminal.holdsScreen)
}
