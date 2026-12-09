import XCTest

final class LinkedInstanceTests: DemoTestCase {
  func testLinkedSwitch() throws {
    app.launchArguments += ["-VisorLinkedServer", try XCTUnwrap(Demo.linkedServer, "bun run ios:ui starts GLaDOS")]
    app.launch()
    XCTAssertTrue(app.buttons["Sidebar"].firstMatch.waitForExistence(timeout: 15))
    app.buttons["Sidebar"].firstMatch.tap()
    XCTAssertTrue(app.buttons["visor-switcher"].waitForExistence(timeout: 10))
    app.buttons["visor-switcher"].tap()

    let linked = app.buttons.matching(identifier: "linked-instance").firstMatch

    XCTAssertTrue(linked.waitForExistence(timeout: 10))
    linked.tap()
    XCTAssertTrue(app.buttons["Showing GLaDOS"].waitForExistence(timeout: 10), "Home didn't switch to GLaDOS")

    // oxlint-disable-next-line visor/comments -- the demo's meetings fill Home's three rows
    // Home shows only the three most urgent needs, which GLaDOS's demo fills with meetings timed from its start.
    let all = app.buttons.matching(NSPredicate(format: "label BEGINSWITH 'All '")).firstMatch

    XCTAssertTrue(all.waitForExistence(timeout: 10), "GLaDOS's Home has no All")
    all.tap()

    let row = app.buttons.matching(identifier: "need-row").matching(NSPredicate(format: "label CONTAINS 'TEST-428'"))
      .firstMatch

    XCTAssertTrue(row.waitForExistence(timeout: 10), "GLaDOS's needs don't list TEST-428")
    row.tap()
    XCTAssertTrue(app.buttons["composer-field"].waitForExistence(timeout: 15), "TEST-428 on GLaDOS didn't open")
  }

  func testRestartLinkedBackend() {
    visit("visor://settings")
    XCTAssertTrue(app.navigationBars["Settings"].waitForExistence(timeout: 15))

    let glados = app.buttons.matching(identifier: "linked-backend").matching(
      NSPredicate(format: "label CONTAINS 'GLaDOS'")
    ).firstMatch

    XCTAssertTrue(waitUntil(glados, "value == 'Connected'", timeout: 20), "GLaDOS's backend never read as Connected")
    glados.press(forDuration: 1.5)

    let restart = app.buttons.matching(NSPredicate(format: "label BEGINSWITH 'Restart backend'")).firstMatch

    XCTAssertTrue(restart.waitForExistence(timeout: 5), "Holding GLaDOS offers no Restart backend")
    restart.tap()
    XCTAssertTrue(
      app.staticTexts["Restart GLaDOS?"].firstMatch.waitForExistence(timeout: 5),
      "Restart backend asked for no confirmation")
    app.buttons.matching(NSPredicate(format: "identifier == 'confirm-restart' OR label == 'Restart backend'"))
      .firstMatch.tap()
    XCTAssertTrue(
      waitUntil(glados, "value IN {'Checking', 'Restarting', 'Reconnecting'}", timeout: 10),
      "GLaDOS's restart never showed its progress")
    XCTAssertTrue(waitUntil(glados, "value == 'Connected'", timeout: 30), "GLaDOS never came back")
  }

  func testOutsideLinksOpenOnYourOwnVisor() throws {
    app.launchArguments += ["-VisorLinkedServer", Demo.server]
    app.launch()
    XCTAssertTrue(app.buttons["Sidebar"].firstMatch.waitForExistence(timeout: 30))
    app.buttons["Sidebar"].firstMatch.tap()
    XCTAssertTrue(app.buttons["visor-switcher"].waitForExistence(timeout: 10))
    app.buttons["visor-switcher"].tap()

    let linked = app.buttons.matching(identifier: "linked-instance").firstMatch

    XCTAssertTrue(linked.waitForExistence(timeout: 10))
    linked.tap()

    let showing = app.buttons.matching(NSPredicate(format: "label BEGINSWITH 'Showing '")).firstMatch

    XCTAssertTrue(showing.waitForExistence(timeout: 10))
    app.open(try XCTUnwrap(URL(string: "visor://home")))
    XCTAssertTrue(app.buttons["Sidebar"].firstMatch.waitForExistence(timeout: 10))
    XCTAssertTrue(showing.waitForNonExistence(timeout: 5), "The link opened on the linked instance")
  }
}
