import VisorKit
import XCTest

final class TranscriptLayoutTests: DemoTestCase {
  private var chatTitle = "Build the Clover Hill hive log app"
  private var chatEnd = "The hive log app is ready for the first spring inspection."

  override func setUp() async throws {
    try await super.setUp()

    let environment = ProcessInfo.processInfo.environment

    if let title = environment["VISOR_LAYOUT_CHAT"], let end = environment["VISOR_LAYOUT_END"] {
      chatTitle = title
      chatEnd = end
    }
  }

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

  private func openTheChat() async throws {
    struct Listed: Decodable {
      struct Chat: Decodable {
        let key: String
        let summary: String
      }

      let chats: [Chat]?
    }

    let listed: Listed = try await DemoAPI.get("/api/dashboard")
    let key = try XCTUnwrap(
      listed.chats?.first { $0.summary.contains(chatTitle) }?.key,
      "The demo has no \(chatTitle), which bun run ios:ui adds with --shaped-chats")

    visit(.chat(key))
    XCTAssertTrue(app.buttons["composer-field"].waitForExistence(timeout: 20))
    XCTAssertTrue(
      waitUntil(timeout: 20) { self.atTheEnd() },
      "\(chatTitle) opened somewhere other than just above the composer: \(String(describing: end)) composer \(composerTop)"
    )
  }

  // oxlint-disable-next-line visor/comments -- UITextView takes a held finger as a selection, so drags start in the left margin
  private func drag(from y: CGFloat, by distance: CGFloat, holding: TimeInterval) {
    let start = app.coordinate(withNormalizedOffset: CGVector(dx: 0.03, dy: y))

    start.press(
      forDuration: 0.05, thenDragTo: start.withOffset(CGVector(dx: 0, dy: distance)), withVelocity: .slow,
      thenHoldForDuration: holding)
  }

  private func shown(
    in start: XCUIElementSnapshot, _ text: (XCUIElementSnapshot) -> String?
  ) -> [(text: String, frame: CGRect)] {
    let area = visibleArea
    var found: [(text: String, frame: CGRect)] = []
    var pending = [start]

    while let node = pending.popLast() {
      pending += node.children

      if let text = text(node), !text.isEmpty, node.frame.intersects(area) { found.append((text, node.frame)) }
    }

    return found
  }

  private func overlappingLines() throws -> [String] {
    let lines = shown(in: try app.snapshot()) { node in
      node.elementType == .textView && node.frame.height > 1 ? node.value as? String : nil
    }

    var found: [String] = []

    for (index, line) in lines.enumerated() {
      for other in lines[(index + 1)...] {
        let shared = line.frame.intersection(other.frame)

        if shared.width > 2 && shared.height > 2 {
          found.append("\(line.text.prefix(40)) at \(line.frame) over \(other.text.prefix(40)) at \(other.frame)")
        }
      }
    }

    return found
  }

  private func expectNoOverlap(_ step: String) throws {
    let found = try overlappingLines()

    XCTAssertTrue(found.isEmpty, "Rows overlap after \(step): \(found.prefix(3).joined(separator: "; "))")
  }

  // Rows above come on screen with estimated heights as the reader scrolls up, and measuring them must never move
  // what is already on screen, under a held finger or in a fling. A reply's prose is one text view, so its blocks are
  // what the scroll follows.
  func testScrollingNeverMovesWhatIsOnScreen() async throws {
    try await openTheChat()
    XCTAssertTrue(
      app.buttons["Latest message"].waitForNonExistence(timeout: 5),
      "The chat opened at its latest reply but offers to jump to it")
    try expectNoOverlap("open")

    let before = try XCTUnwrap(end)

    drag(from: 0.4, by: 80, holding: 0.5)

    let after = try XCTUnwrap(end, "The chat's end left the screen when a drag began")
    let moved = after.minY - before.minY

    XCTAssertTrue(after.intersects(visibleArea), "The chat's end left the screen when a drag began: \(after)")
    XCTAssertTrue((50...100).contains(moved), "An 80 pt drag moved the chat's end by \(moved) pt")
    try expectNoOverlap("nudge")

    for step in 1...6 {
      let tracked = try follow(step)

      drag(from: 0.3, by: 250, holding: 0.3)

      let after = try XCTUnwrap(
        try located(tracked, near: tracked.frame.minY + 250),
        "\(tracked.text.prefix(40)) left the screen on a 250 pt drag at step \(step)")
      let moved = after.frame.minY - tracked.frame.minY

      XCTAssertTrue(
        (180...290).contains(moved), "A 250 pt drag moved \(tracked.text.prefix(40)) by \(moved) pt at step \(step)")
      try expectNoOverlap("drag-\(step)")
    }

    for step in 1...6 {
      let tracked = try follow(step)

      app.swipeDown(velocity: 800)

      XCTAssertTrue(
        waitUntil(timeout: 5) { self.app.buttons["Latest message"].exists }, "A fling up landed at the latest reply")

      let after = try located(tracked, near: tracked.frame.minY)

      XCTAssertTrue(
        after.map { $0.frame.minY > tracked.frame.minY } ?? true,
        "A fling up moved \(tracked.text.prefix(40)) up, from \(tracked.frame) to \(String(describing: after?.frame)), at step \(step)"
      )
      XCTAssertFalse(atTheEnd(), "A fling up came back to the chat's end")
      try expectNoOverlap("fling-\(step)")
    }

    for step in 1...24 where !atTheEnd() || app.buttons["Latest message"].exists {
      app.swipeUp(velocity: .fast)
      try expectNoOverlap("down-\(step)")
    }

    XCTAssertTrue(waitUntil(timeout: 5) { self.atTheEnd() }, "Scrolling back down never reached the chat's end")
    XCTAssertTrue(
      app.buttons["Latest message"].waitForNonExistence(timeout: 5),
      "At the latest reply the chat still offers to jump to it")
    try expectNoOverlap("bottom")
  }

  private func follow(_ step: Int) throws -> (text: String, frame: CGRect) {
    let pieces = try shownPieces()
    let staying = pieces.filter { $0.frame.minY < composerTop - 260 }
    let unique = staying.filter { piece in pieces.filter { $0.text == piece.text }.count == 1 }

    return try XCTUnwrap(
      (unique.isEmpty ? staying : unique).max { $0.frame.minY < $1.frame.minY },
      "Nothing on screen to follow at step \(step): \(pieces.map { "\($0.text.prefix(20)) \($0.frame)" })")
  }

  // Tool rows and pictures repeat their labels, so the piece followed is the match nearest where it should be.
  private func located(
    _ tracked: (text: String, frame: CGRect), near y: CGFloat
  ) throws -> (
    text: String, frame: CGRect
  )? {
    try shownPieces().filter { $0.text == tracked.text }.min { abs($0.frame.minY - y) < abs($1.frame.minY - y) }
  }

  private func shownPieces() throws -> [(text: String, frame: CGRect)] {
    shown(in: try app.collectionViews["transcript"].snapshot()) { node in
      [.staticText, .button].contains(node.elementType) && node.frame.height > 2 ? node.label : nil
    }
  }
}
