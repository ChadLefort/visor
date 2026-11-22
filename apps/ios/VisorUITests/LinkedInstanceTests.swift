import XCTest

final class LinkedInstanceTests: DemoTestCase {
  func testLinkedSwitch() {
    app.launchArguments += ["-VisorFakeLinked", "YES"]
    app.launch()
    XCTAssertTrue(app.buttons["Sidebar"].firstMatch.waitForExistence(timeout: 15))
    app.buttons["Sidebar"].firstMatch.tap()
    XCTAssertTrue(app.buttons["visor-switcher"].waitForExistence(timeout: 10))
    app.buttons["visor-switcher"].tap()

    let linked = app.buttons.matching(identifier: "linked-instance").firstMatch

    XCTAssertTrue(linked.waitForExistence(timeout: 10))
    shot("linked-switcher")
    linked.tap()

    let row = app.buttons.matching(identifier: "need-row").firstMatch

    XCTAssertTrue(row.waitForExistence(timeout: 10))
    shot("linked-home")
    row.tap()
    XCTAssertTrue(
      app.buttons["composer-field"].waitForExistence(timeout: 10) || app.navigationBars["Calendar"].exists
        || app.navigationBars["Todos"].exists)
    shot("linked-opened")
    app.navigationBars.buttons.firstMatch.tap()

    // A conversation's row opens it on the instance shown, found in the whole list: by afternoon the
    // demo's meetings fill Home's card.
    let all = app.buttons.matching(NSPredicate(format: "label BEGINSWITH 'All '")).firstMatch

    XCTAssertTrue(all.waitForExistence(timeout: 10))
    all.tap()

    let chat = app.buttons.matching(identifier: "need-row").matching(NSPredicate(format: "label CONTAINS 'TEST-'"))
      .firstMatch

    XCTAssertTrue(chat.waitForExistence(timeout: 10))
    chat.tap()
    XCTAssertTrue(app.buttons["composer-field"].waitForExistence(timeout: 15))
    shot("linked-conversation")
  }

  /// A widget's or the Live Activity's link opens on this phone's own Visor, whose rows they show,
  /// even while a linked instance is shown.
  func testOutsideLinksOpenOnYourOwnVisor() throws {
    app.launchArguments += ["-VisorFakeLinked", "YES"]
    launchPastIconNote()
    XCTAssertTrue(app.buttons["Sidebar"].firstMatch.waitForExistence(timeout: 30))
    app.buttons["Sidebar"].firstMatch.tap()
    XCTAssertTrue(app.buttons["visor-switcher"].waitForExistence(timeout: 10))
    app.buttons["visor-switcher"].tap()

    let linked = app.buttons.matching(identifier: "linked-instance").firstMatch

    XCTAssertTrue(linked.waitForExistence(timeout: 10))
    linked.tap()

    let showing = app.buttons.matching(NSPredicate(format: "label BEGINSWITH 'Showing '")).firstMatch

    XCTAssertTrue(showing.waitForExistence(timeout: 10))
    XCUIDevice.shared.system.open(try XCTUnwrap(URL(string: "visor://home")))

    let open = springboard.buttons["Open"].firstMatch

    if open.waitForExistence(timeout: 3) { open.tap() }

    XCTAssertTrue(app.buttons["Sidebar"].firstMatch.waitForExistence(timeout: 10))
    XCTAssertTrue(showing.waitForNonExistence(timeout: 5), "The link opened on the linked instance")
  }
}
