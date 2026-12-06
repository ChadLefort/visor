import XCTest

final class TerminalSwitcherTests: DemoTestCase {
  // oxlint-disable-next-line visor/comments
  /// Expects `VISOR_REX_ORDER=1` with the linked demos, the shown one started with a throwaway
  /// `DEMO_REX_SERVER` holding session alpha. With GLaDOS's section saved first, GLaDOS's fixture session is the
  /// switcher's page before alpha, and picking a pane there takes the terminal's place.
  func testSwitchesToAPaneOnAnotherVisor() throws {
    guard ProcessInfo.processInfo.environment["VISOR_REX_ORDER"] == "1" else {
      throw XCTSkip("VISOR_REX_ORDER says the shown demo has no Rex of the test's own.")
    }

    try visitLinkedTerminals(
      ["-terminalRexHostOrder", "\"https://visor-glados.local:3141\""], keeping: ["terminalRexHostOrder"])

    let one = labelled("one,")
    let title = app.buttons.matching(NSPredicate(format: "label BEGINSWITH 'Rex:'")).firstMatch

    XCTAssertTrue(labelled("GLaDOS,").waitForExistence(timeout: 30), "GLaDOS's section didn't show")
    XCTAssertTrue(reveal(one), "The shown Visor's alpha session didn't list its tab")
    one.tap()
    XCTAssertTrue(waitUntil(title, "label CONTAINS 'alpha'", timeout: 15), "alpha's pane didn't open")

    title.tap()
    XCTAssertTrue(labelled("Visor, alpha").waitForExistence(timeout: 10), "The switcher didn't badge alpha's page")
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
