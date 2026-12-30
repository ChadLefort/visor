import XCTest

final class TerminalOrderTests: DemoTestCase {
  // oxlint-disable-next-line visor/comments -- a drag lifts only from a press shorter than the one that opens the menu, so a swipe from a header still scrolls the list
  func testReordersRexSessionsAndTabs() async throws {
    try await RexSetup.alphaAndBeta()
    try visitLinkedTerminals(on: Demo.rexServer)

    let alpha = app.buttons["alpha"].firstMatch
    let beta = app.buttons["beta"].firstMatch

    XCTAssertTrue(alpha.waitForExistence(timeout: 15), "Rex's alpha session didn't show")
    XCTAssertTrue(beta.waitForExistence(timeout: 5))

    let (upper, lower) = alpha.frame.minY < beta.frame.minY ? ("alpha", "beta") : ("beta", "alpha")

    XCTAssertTrue(
      drag(app.buttons[lower].firstMatch, onto: app.buttons[upper].firstMatch, at: 0.2) {
        self.app.buttons[lower].frame.minY < self.app.buttons[upper].frame.minY
      }, "The dropped session didn't move above the other")
    shot("rex-sessions-moved")
    let sessions = try await RexSetup.sessions().map(\.label)

    XCTAssertEqual(sessions, [lower, upper], "Rex didn't keep the sessions' order")

    let one = labelled("one,")
    let two = labelled("two,")

    XCTAssertTrue(reveal(two), "alpha's split tab didn't show")

    let twoFirst = two.frame.minY < one.frame.minY

    XCTAssertTrue(
      drag(two, onto: one, at: twoFirst ? 0.8 : 0.2) { (two.frame.minY < one.frame.minY) != twoFirst },
      "The dropped tab didn't move")
    shot("rex-tabs-moved")
    let tabs = try await RexSetup.sessions().first { $0.label == "alpha" }?.windows.map(\.label)

    XCTAssertEqual(tabs, twoFirst ? ["one", "two"] : ["two", "one"], "Rex didn't keep the tabs' order")

    let glados = labelled("GLaDOS,")

    XCTAssertTrue(glados.waitForExistence(timeout: 30), "GLaDOS's section didn't show")
    XCTAssertTrue(labelled("code,").waitForExistence(timeout: 10), "GLaDOS's Rex didn't list its tabs")
    XCTAssertTrue(reveal(glados))
    XCTAssertGreaterThan(scrolled(from: glados), 20, "The list didn't scroll under a swipe from a header")
  }

  // oxlint-disable-next-line visor/comments -- iOS lifts a row about 0.1 s before its menu, and a busy simulator's touch is as late
  /// A shorter press scrolls the list and a longer one opens the row's menu, and a busy simulator is off by more than
  /// the time between them, so a press that missed is made again.
  private func drag(
    _ element: XCUIElement, onto target: XCUIElement, at height: CGFloat, moved: @escaping () -> Bool
  ) -> Bool {
    for seconds in [0.65, 0.7, 0.6] {
      element.coordinate(withNormalizedOffset: CGVector(dx: 0.2, dy: 0.5))
        .press(
          forDuration: seconds, thenDragTo: target.coordinate(withNormalizedOffset: CGVector(dx: 0.2, dy: height)),
          withVelocity: .default, thenHoldForDuration: 1)

      if app.buttons["Rename"].exists {
        app.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.05)).tap()
      } else if waitUntil(timeout: 5, moved) {
        return true
      } else {
        app.swipeDown()
      }
    }

    return false
  }
}
