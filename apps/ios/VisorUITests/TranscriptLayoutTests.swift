import XCTest

final class TranscriptLayoutTests: DemoTestCase {
  private var chatTitle = "Rebuild the chamber board with me"
  private var lastReply = "Round 60 of the chamber board is in."

  override func setUp() async throws {
    try await super.setUp()

    let environment = ProcessInfo.processInfo.environment

    if let title = environment["VISOR_LAYOUT_CHAT"], let end = environment["VISOR_LAYOUT_END"] {
      chatTitle = title
      lastReply = end
    }
  }

  // oxlint-disable-next-line visor/comments
  // SelectableLine wraps a non-editable UITextView, so XCTest exposes its text in `value`.
  private var latest: XCUIElement {
    app.textViews.matching(NSPredicate(format: "value BEGINSWITH %@", lastReply)).firstMatch
  }

  private var visibleArea: CGRect {
    let window = app.windows.firstMatch.frame
    let bar = app.navigationBars.firstMatch.frame

    return CGRect(x: window.minX, y: bar.maxY, width: window.width, height: window.maxY - bar.maxY)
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
    XCTAssertTrue(latest.waitForExistence(timeout: 20), "\(chatTitle) never drew its latest reply")
    XCTAssertTrue(
      waitUntil(timeout: 5) { self.latest.isHittable && self.visibleArea.intersects(self.latest.frame) },
      "\(chatTitle) opened somewhere other than its latest reply")
    XCTAssertTrue(
      app.buttons["Latest message"].waitForNonExistence(timeout: 5),
      "The chat opened at its latest reply but offers to jump to it")
    try expectNoOverlap("open")

    for step in 1...4 {
      app.swipeDown(velocity: .fast)
      try expectNoOverlap("up-\(step)")
    }

    for step in 1...12 where !latest.isHittable {
      app.swipeUp(velocity: .fast)
      try expectNoOverlap("down-\(step)")
    }

    XCTAssertTrue(hittable(latest, timeout: 5), "Scrolling back down never reached the latest reply")
    XCTAssertTrue(
      app.buttons["Latest message"].waitForNonExistence(timeout: 5),
      "At the latest reply the chat still offers to jump to it")
    try expectNoOverlap("bottom")
  }
}
