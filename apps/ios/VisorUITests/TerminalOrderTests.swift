import XCTest

final class TerminalOrderTests: DemoTestCase {
  // oxlint-disable-next-line visor/comments
  /// Holding a machine's header and dragging it onto another's puts it in that one's place, and the phone
  /// keeps the order.
  func testDragsAMachineSectionOntoAnother() throws {
    try visitLinkedTerminals(keepingOrder: true)

    let shown = app.buttons.matching(NSPredicate(format: "label BEGINSWITH 'Visor, ' AND label ENDSWITH ' sessions'"))
      .firstMatch
    let glados = labelled("GLaDOS,")
    let gladosFirst = { glados.frame.minY < shown.frame.minY }

    XCTAssertTrue(glados.waitForExistence(timeout: 30), "GLaDOS's section didn't show")
    XCTAssertTrue(shown.waitForExistence(timeout: 10))

    // oxlint-disable-next-line visor/comments
    // A shown Visor with Rex sessions pushes the lower header down to the tab bar, which takes the drop.
    if max(glados.frame.maxY, shown.frame.maxY) > app.frame.height * 0.8 {
      app.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.65))
        .press(
          forDuration: 0.05, thenDragTo: app.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.5)),
          withVelocity: .slow, thenHoldForDuration: 0.3)
    }

    let wasFirst = gladosFirst()
    let (moving, target) = wasFirst ? (glados, shown) : (shown, glados)

    moving.coordinate(withNormalizedOffset: CGVector(dx: 0.3, dy: 0.5))
      .press(
        forDuration: 1, thenDragTo: target.coordinate(withNormalizedOffset: CGVector(dx: 0.3, dy: 0.5)),
        withVelocity: .slow, thenHoldForDuration: 0.5)

    XCTAssertTrue(
      waitUntil(timeout: 10) { gladosFirst() != wasFirst }, "The dropped section didn't take the other's place")
    XCTAssertEqual(glados.value as? String, "Open", "The hold folded the section")
    shot("rex-machines-moved")

    try visitLinkedTerminals(keepingOrder: true)
    XCTAssertTrue(glados.waitForExistence(timeout: 30))
    XCTAssertTrue(shown.waitForExistence(timeout: 10))
    XCTAssertNotEqual(gladosFirst(), wasFirst, "The phone didn't keep the order")
  }

  // oxlint-disable-next-line visor/comments
  /// Keeps the phone's folds, since a launch argument would override what a tap saves.
  func testFoldsAMachineFromItsHeader() throws {
    try visitLinkedTerminals(keepingFolds: true)

    let glados = labelled("GLaDOS,")

    XCTAssertTrue(glados.waitForExistence(timeout: 30), "GLaDOS's section didn't show")

    let was = try XCTUnwrap(glados.value as? String)
    let other = was == "Open" ? "Folded" : "Open"

    glados.tap()
    XCTAssertTrue(waitUntil(glados, "value == '\(other)'"), "A tap didn't fold or open the section")
    glados.tap()
    XCTAssertTrue(waitUntil(glados, "value == '\(was)'"), "A second tap didn't undo the first")
  }

  // oxlint-disable-next-line visor/comments
  /// A swipe that starts on a machine's header scrolls the list. The text is large so the list is taller than
  /// the screen.
  func testScrollsFromAMachineHeader() throws {
    try visitLinkedTerminals(["-UIPreferredContentSizeCategoryName", "UICTContentSizeCategoryAccessibilityXL"])

    let glados = labelled("GLaDOS,")

    XCTAssertTrue(glados.waitForExistence(timeout: 30), "GLaDOS's section didn't show")
    XCTAssertTrue(labelled("code,").waitForExistence(timeout: 10), "GLaDOS's Rex didn't list its tabs")

    XCTAssertGreaterThan(scrolled(from: glados), 60, "The list didn't scroll under a swipe from the header")
  }

  // oxlint-disable-next-line visor/comments
  /// Another Visor's tabs move in that Visor's Rex: GLaDOS's fixture moves its gemini tab first, then back.
  func testMovesATabOnAnotherVisor() throws {
    try visitLinkedTerminals()

    let code = app.buttons.matching(NSPredicate(format: "label BEGINSWITH 'code,'")).firstMatch
    let gemini = app.buttons.matching(NSPredicate(format: "label CONTAINS 'gemini' AND label CONTAINS '1 pane'"))
      .firstMatch
    let geminiFirst = { gemini.frame.minY < code.frame.minY }

    XCTAssertTrue(labelled("GLaDOS,").waitForExistence(timeout: 30), "GLaDOS's section didn't show")
    XCTAssertTrue(reveal(gemini), "GLaDOS's fixture session didn't list its tab")
    XCTAssertFalse(geminiFirst())

    gemini.press(forDuration: 1.2)
    app.buttons["Move up"].firstMatch.tap()
    XCTAssertTrue(waitUntil(timeout: 10) { geminiFirst() }, "The tab didn't move up")
    shot("linked-rex-tab-moved")

    try visitLinkedTerminals()
    XCTAssertTrue(labelled("GLaDOS,").waitForExistence(timeout: 30), "GLaDOS's section didn't show again")
    XCTAssertTrue(reveal(gemini))
    XCTAssertTrue(geminiFirst(), "GLaDOS's Rex didn't keep the order")

    gemini.press(forDuration: 1.2)
    app.buttons["Move down"].firstMatch.tap()
    XCTAssertTrue(waitUntil(timeout: 10) { !geminiFirst() }, "The tab didn't move back")
  }

  // oxlint-disable-next-line visor/comments
  /// Expects `VISOR_REX_ORDER=1` against a writable demo started with a throwaway `DEMO_REX_SERVER` holding
  /// sessions alpha and beta, alpha with tabs one (one pane) and two (split in two). It moves the lower session
  /// above the other, and two to the other side of one, and Rex keeps both. A drag lifts only from a press
  /// shorter than the one that opens the menu.
  func testReordersRexSessionsAndTabs() async throws {
    guard ProcessInfo.processInfo.environment["VISOR_REX_ORDER"] == "1" else {
      throw XCTSkip("VISOR_REX_ORDER says no Rex of the test's own with sessions to move.")
    }

    try requireWritableDemo()
    visit(
      "visor://terminals",
      ["-terminalCollapsedRexSessions", "", "-terminalFoldedRexHosts", "", "-terminalRexHostFilters", ""])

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
    let sessions = try await rexOrder().map(\.label)

    XCTAssertEqual(sessions, [lower, upper], "Rex didn't keep the sessions' order")

    let one = labelled("one,")
    let two = labelled("two,")

    XCTAssertTrue(reveal(two), "alpha's split tab didn't show")

    let twoFirst = two.frame.minY < one.frame.minY

    drag(two, onto: one, at: twoFirst ? 0.8 : 0.2)
    XCTAssertTrue(
      waitUntil(timeout: 10) { (two.frame.minY < one.frame.minY) != twoFirst }, "The dropped tab didn't move")
    shot("rex-tabs-moved")
    let tabs = try await rexOrder().first { $0.label == "alpha" }?.windows.map(\.label)

    XCTAssertEqual(tabs, twoFirst ? ["one", "two"] : ["two", "one"], "Rex didn't keep the tabs' order")
  }

  private func drag(_ element: XCUIElement, onto target: XCUIElement, at height: CGFloat) {
    element.coordinate(withNormalizedOffset: CGVector(dx: 0.2, dy: 0.5))
      .press(
        forDuration: 0.6, thenDragTo: target.coordinate(withNormalizedOffset: CGVector(dx: 0.2, dy: height)),
        withVelocity: .default, thenHoldForDuration: 1)
  }

  private struct RexListed: Decodable {
    struct Window: Decodable { let label: String }

    let label: String
    let windows: [Window]
  }

  private func rexOrder() async throws -> [RexListed] {
    struct Listing: Decodable { let sessions: [RexListed] }

    let url = try XCTUnwrap(URL(string: "\(Demo.server)/api/rex/sessions"))
    let (data, _) = try await URLSession.shared.data(from: url)

    return try JSONDecoder().decode(Listing.self, from: data).sessions
  }
}
