import XCTest

final class PanesTests: DemoTestCase {
  func testHoldingATitleOpensAndMovesPanes() throws {
    app.launch()
    XCTAssertTrue(app.staticTexts["Needs you"].waitForExistence(timeout: 15))

    let picker = app.searchFields["pane-picker-field"]

    drag(from: 0.09, to: 0.5)
    XCTAssertFalse(picker.waitForExistence(timeout: 2), "A pane let go on the cross still opened")

    drag(from: 0.09, to: 0.75)
    XCTAssertTrue(picker.waitForExistence(timeout: 5))
    XCTAssertGreaterThan(picker.frame.minY, app.frame.midY)

    drag(from: 0.09, to: 0.75)
    XCTAssertTrue(waitUntil(picker, "exists == true"))
    XCTAssertLessThan(picker.frame.minY, app.frame.midY)

    drag(from: 0.55, to: 0.6, across: 0.99)
    XCTAssertTrue(
      app.staticTexts["Needs you"].waitForNonExistence(timeout: 5), "A pane let go off the side stayed open")
    XCTAssertTrue(picker.exists)
  }

  func testHoldingATitleThatIsAMenuOpensAPane() throws {
    try launchShowingGLaDOS()

    drag(from: 0.09, to: 0.75)
    XCTAssertTrue(app.searchFields["pane-picker-field"].waitForExistence(timeout: 5))

    app.buttons["Showing GLaDOS"].tap()
    XCTAssertTrue(app.buttons["Back to Visor"].waitForExistence(timeout: 5), "A tap no longer opens the title's menu")
  }

  private func drag(from start: CGFloat, to end: CGFloat, across: CGFloat = 0.5) {
    let finger = app.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: start))

    finger.press(
      forDuration: 0.6, thenDragTo: app.coordinate(withNormalizedOffset: CGVector(dx: across, dy: end)),
      withVelocity: .default, thenHoldForDuration: 1)
  }
}
