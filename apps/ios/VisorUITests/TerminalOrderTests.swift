import XCTest

final class TerminalOrderTests: DemoTestCase {
  // oxlint-disable-next-line visor/comments -- a drag's press is shorter than the menu's
  /// On the Rex demo's sessions alpha and beta, it moves the lower session above the other, and alpha's tab
  /// two to the other side of one, and Rex keeps both. A drag lifts only from a press shorter than the one that
  /// opens the menu, so a swipe from a header still scrolls the list.
  func testReordersRexSessionsAndTabs() async throws {
    try await RexSetup.alphaAndBeta()
    try visitLinkedTerminals(on: Demo.rexServer)

    let alpha = app.buttons["alpha"].firstMatch
    let beta = app.buttons["beta"].firstMatch

    XCTAssertTrue(alpha.waitForExistence(timeout: 15), "Rex's alpha session didn't show")
    XCTAssertTrue(beta.waitForExistence(timeout: 5))

    let (upper, lower) = alpha.frame.minY < beta.frame.minY ? ("alpha", "beta") : ("beta", "alpha")

    drag(app.buttons[lower].firstMatch, onto: app.buttons[upper].firstMatch, at: 0.2)
    XCTAssertTrue(
      waitUntil(timeout: 10) { self.app.buttons[lower].frame.minY < self.app.buttons[upper].frame.minY },
      "The dropped session didn't move above the other")
    shot("rex-sessions-moved")
    let sessions = try await RexSetup.sessions().map(\.label)

    XCTAssertEqual(sessions, [lower, upper], "Rex didn't keep the sessions' order")

    let one = labelled("one,")
    let two = labelled("two,")

    XCTAssertTrue(reveal(two), "alpha's split tab didn't show")

    let twoFirst = two.frame.minY < one.frame.minY

    drag(two, onto: one, at: twoFirst ? 0.8 : 0.2)
    XCTAssertTrue(
      waitUntil(timeout: 10) { (two.frame.minY < one.frame.minY) != twoFirst }, "The dropped tab didn't move")
    shot("rex-tabs-moved")
    let tabs = try await RexSetup.sessions().first { $0.label == "alpha" }?.windows.map(\.label)

    XCTAssertEqual(tabs, twoFirst ? ["one", "two"] : ["two", "one"], "Rex didn't keep the tabs' order")

    let glados = labelled("GLaDOS,")

    XCTAssertTrue(glados.waitForExistence(timeout: 30), "GLaDOS's section didn't show")
    XCTAssertTrue(labelled("code,").waitForExistence(timeout: 10), "GLaDOS's Rex didn't list its tabs")
    XCTAssertTrue(reveal(glados))
    XCTAssertGreaterThan(scrolled(from: glados), 20, "The list didn't scroll under a swipe from a header")
  }

  private func drag(_ element: XCUIElement, onto target: XCUIElement, at height: CGFloat) {
    element.coordinate(withNormalizedOffset: CGVector(dx: 0.2, dy: 0.5))
      .press(
        forDuration: 0.6, thenDragTo: target.coordinate(withNormalizedOffset: CGVector(dx: 0.2, dy: height)),
        withVelocity: .default, thenHoldForDuration: 1)
  }
}
