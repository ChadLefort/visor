import XCTest

final class TerminalSwitcherTests: DemoTestCase {
  // oxlint-disable-next-line visor/comments
  /// On the Rex demo, linked to GLaDOS and holding session alpha. With GLaDOS's section saved first, GLaDOS's
  /// fixture session is the switcher's page before alpha, and picking a pane there takes the terminal's place.
  func testSwitchesToAPaneOnAnotherVisor() async throws {
    try await RexSetup.alphaAndBeta()
    try visitLinkedTerminals(
      ["-terminalRexHostOrder", "\"https://visor-glados.local:3141\""], keeping: ["terminalRexHostOrder"],
      on: Demo.rexServer)

    let one = labelled("one,")
    let title = app.buttons.matching(NSPredicate(format: "label BEGINSWITH 'Rex:'")).firstMatch

    XCTAssertTrue(labelled("GLaDOS,").waitForExistence(timeout: 30), "GLaDOS's section didn't show")
    XCTAssertTrue(reveal(one), "The shown Visor's alpha session didn't list its tab")
    one.tap()
    XCTAssertTrue(waitUntil(title, "label CONTAINS 'alpha'", timeout: 15), "alpha's pane didn't open")

    title.tap()
    XCTAssertTrue(labelled("Visor, alpha").waitForExistence(timeout: 10), "The switcher didn't badge alpha's page")
    XCTAssertTrue(
      waitUntil(app.pageIndicators.firstMatch, "value == 'page 2 of 3'", timeout: 15),
      "GLaDOS's page never came in before alpha's")
    app.swipeRight()
    XCTAssertTrue(
      labelled("GLaDOS, fixture").waitForExistence(timeout: 15), "GLaDOS's session wasn't the page before alpha")
    shot("rex-switcher-linked")

    let gemini = app.buttons.matching(NSPredicate(format: "label BEGINSWITH 'gemini'")).firstMatch

    XCTAssertTrue(gemini.waitForExistence(timeout: 10), "GLaDOS's page showed no gemini card")
    gemini.tap()
    XCTAssertTrue(waitUntil(title, "label CONTAINS 'fixture · tab 2'", timeout: 15), "GLaDOS's pane didn't open")
    XCTAssertFalse(app.staticTexts["The terminal didn't start"].exists)

    app.navigationBars.buttons.firstMatch.tap()
    XCTAssertTrue(labelled("GLaDOS,").waitForExistence(timeout: 10), "Back didn't return to Terminals")
    XCTAssertFalse(title.exists, "The pane opened over alpha's instead of in its place")
  }
}
