import XCTest

/// Runs on the owner's phone against their own Visor, signed in as it is: opens a linked instance from
/// the sidebar, then one of its rows. It only reads, and sends nothing.
@MainActor
final class OnDevice: XCTestCase {
  func testLinkedInstance() throws {
    try XCTSkipIf(
      ProcessInfo.processInfo.environment["SIMULATOR_UDID"] != nil, "It runs on a phone signed in to its own Visor.")
    continueAfterFailure = false

    let app = XCUIApplication()

    app.launch()

    let sidebar = app.buttons["Sidebar"].firstMatch

    XCTAssertTrue(sidebar.waitForExistence(timeout: 20))
    sidebar.tap()

    let switcher = app.buttons["visor-switcher"]

    XCTAssertTrue(switcher.waitForExistence(timeout: 10), "The sidebar has no linked instances to switch to")
    shot("device-sidebar")
    switcher.tap()

    let linked = app.buttons.matching(identifier: "linked-instance").firstMatch

    XCTAssertTrue(linked.waitForExistence(timeout: 10), "The sidebar lists no linked instances")
    linked.tap()

    let row = app.buttons.matching(identifier: "need-row").firstMatch

    try XCTSkipUnless(row.waitForExistence(timeout: 15), "The linked instance has nothing to open.")
    shot("device-instance")
    row.tap()
    XCTAssertTrue(row.waitForNonExistence(timeout: 10), "The row opened nothing")
    shot("device-linked-conversation")
  }
}
