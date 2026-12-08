import XCTest

final class ReplyProseTests: DemoTestCase {
  func testAReplyReadsBlockByBlock() async throws {
    let key = try await startChat("Draft this week's notes for me.")

    visit("visor://chat/\(key)")

    let opening = app.staticTexts["Here is a first draft:"].firstMatch
    let heading = app.staticTexts["This week"].firstMatch
    let item = app.staticTexts.matching(NSPredicate(format: "label BEGINSWITH '• Saved carts'")).firstMatch
    let closing = app.staticTexts["Want it shorter, or grouped by area?"].firstMatch

    XCTAssertTrue(closing.waitForExistence(timeout: 30), "The reply's last paragraph isn't an element of its own")

    for (block, name) in [(opening, "first paragraph"), (heading, "heading"), (item, "list item")] {
      XCTAssertTrue(block.exists, "The reply's \(name) isn't an element of its own")
    }

    let frames = [opening, heading, item, closing].map(\.frame)

    shot("reply-prose-blocks")

    for (above, below) in zip(frames, frames.dropFirst()) {
      XCTAssertLessThanOrEqual(above.maxY, below.minY + 1, "Block frames overlap: \(above) over \(below)")
    }
  }
}
