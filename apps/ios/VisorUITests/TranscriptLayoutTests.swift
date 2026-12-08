import XCTest

final class TranscriptLayoutTests: DemoTestCase {
  private var chatTitle = "Rebuild the chamber board with me"
  private var chatEnd = "Your photo matches what I see, apart from the last row."

  override func setUp() async throws {
    try await super.setUp()

    let environment = ProcessInfo.processInfo.environment

    if let title = environment["VISOR_LAYOUT_CHAT"], let end = environment["VISOR_LAYOUT_END"] {
      chatTitle = title
      chatEnd = end
    }
  }

  // oxlint-disable-next-line visor/comments
  // SelectableLine wraps a non-editable UITextView, so XCTest exposes its text in `value`. Earlier replies can end the
  // same way, so the chat's end is the lowest match.
  private var end: CGRect? {
    app.textViews.matching(NSPredicate(format: "value BEGINSWITH %@", chatEnd)).allElementsBoundByIndex
      .map(\.frame).filter { !$0.isEmpty }.max { $0.maxY < $1.maxY }
  }

  private var composerTop: CGFloat { app.buttons["composer-field"].firstMatch.frame.minY }

  private var visibleArea: CGRect {
    let window = app.windows.firstMatch.frame
    let bar = app.navigationBars.firstMatch.frame

    return CGRect(x: window.minX, y: bar.maxY, width: window.width, height: window.maxY - bar.maxY)
  }

  private func atTheEnd() -> Bool {
    guard let end else { return false }

    return end.maxY <= composerTop && composerTop - end.maxY < 80
  }

  private func overlappingLines() throws -> [String] {
    let area = visibleArea
    var lines: [(CGRect, String)] = []
    var pending = [try app.snapshot()]

    while let node = pending.popLast() {
      pending += node.children

      if node.elementType == .textView, let text = node.value as? String, !text.isEmpty, node.frame.height > 1,
        node.frame.intersects(area)
      {
        lines.append((node.frame, text))
      }
    }

    var found: [String] = []

    for (index, line) in lines.enumerated() {
      for other in lines[(index + 1)...] {
        let shared = line.0.intersection(other.0)

        if shared.width > 2 && shared.height > 2 {
          found.append("\(line.1.prefix(40)) at \(line.0) over \(other.1.prefix(40)) at \(other.0)")
        }
      }
    }

    return found
  }

  private func expectNoOverlap(_ step: String) throws {
    let found = try overlappingLines()

    shot("transcript-\(step)")
    XCTAssertTrue(found.isEmpty, "Rows overlap after \(step): \(found.prefix(3).joined(separator: "; "))")
  }

  func testALongChatOpensAtItsLatestAndNeverOverlaps() throws {
    visit("visor://chats")
    XCTAssertTrue(app.navigationBars["Chats"].waitForExistence(timeout: 15))

    let row = app.buttons.matching(NSPredicate(format: "label CONTAINS %@", chatTitle)).firstMatch
    let more = app.buttons.matching(NSPredicate(format: "label BEGINSWITH 'Show '")).firstMatch

    if !hittable(row, timeout: 5) && more.exists { more.tap() }

    XCTAssertTrue(hittable(row, timeout: 10), "The chat list has no \(chatTitle)")
    row.tap()
    XCTAssertTrue(app.buttons["composer-field"].waitForExistence(timeout: 20))
    XCTAssertTrue(
      waitUntil(timeout: 20) { self.atTheEnd() },
      "\(chatTitle) opened somewhere other than just above the composer: \(String(describing: end)) composer \(composerTop)"
    )
    XCTAssertTrue(
      app.buttons["Latest message"].waitForNonExistence(timeout: 5),
      "The chat opened at its latest reply but offers to jump to it")
    try expectNoOverlap("open")

    let before = try XCTUnwrap(end)
    // oxlint-disable-next-line visor/comments
    // The drag starts in the left margin, where no text view can take a held finger as a selection.
    let start = app.coordinate(withNormalizedOffset: CGVector(dx: 0.03, dy: 0.4))

    start.press(
      forDuration: 0.05, thenDragTo: start.withOffset(CGVector(dx: 0, dy: 80)), withVelocity: .slow,
      thenHoldForDuration: 0.5)

    let after = try XCTUnwrap(end, "The chat's end left the screen when a drag began")
    let moved = after.minY - before.minY

    XCTAssertTrue(after.intersects(visibleArea), "The chat's end left the screen when a drag began: \(after)")
    XCTAssertTrue((50...100).contains(moved), "An 80 pt drag moved the chat's end by \(moved) pt")
    try expectNoOverlap("nudge")

    for step in 1...4 {
      app.swipeDown(velocity: .fast)
      try expectNoOverlap("up-\(step)")
    }

    for step in 1...12 where !atTheEnd() {
      app.swipeUp(velocity: .fast)
      try expectNoOverlap("down-\(step)")
    }

    XCTAssertTrue(waitUntil(timeout: 5) { self.atTheEnd() }, "Scrolling back down never reached the chat's end")
    XCTAssertTrue(
      app.buttons["Latest message"].waitForNonExistence(timeout: 5),
      "At the latest reply the chat still offers to jump to it")
    try expectNoOverlap("bottom")
  }
}
