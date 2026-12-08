import XCTest

final class ChatsTests: DemoTestCase {
  private var chambers: XCUIElement { labelled("test-chambers, ") }
  private var turrets: XCUIElement { labelled("turret-calibration, ") }

  private var chambersFirst: Bool { chambers.frame.minY < turrets.frame.minY }

  private func openChats() {
    visit("visor://chats")
    XCTAssertTrue(chambers.waitForExistence(timeout: 20))
    XCTAssertTrue(turrets.waitForExistence(timeout: 5))
  }

  func testProjectHeaderGestures() throws {
    openChats()

    chambers.tap()
    XCTAssertTrue(waitUntil(chambers, "value == 'Folded'"), "A tap didn't fold the group")
    chambers.tap()
    XCTAssertTrue(waitUntil(chambers, "value == 'Open'"), "A second tap didn't open the group")

    chambers.press(forDuration: 1)
    XCTAssertTrue(app.navigationBars["Edit project"].waitForExistence(timeout: 5), "Holding a header didn't edit it")
    app.buttons["Cancel"].firstMatch.tap()
    XCTAssertTrue(app.navigationBars["Edit project"].waitForNonExistence(timeout: 5))

    let wasFirst = chambersFirst
    let (moving, target) = wasFirst ? (chambers, turrets) : (turrets, chambers)

    moving.coordinate(withNormalizedOffset: CGVector(dx: 0.3, dy: 0.5))
      .press(
        forDuration: 1, thenDragTo: target.coordinate(withNormalizedOffset: CGVector(dx: 0.3, dy: 0.5)),
        withVelocity: .slow, thenHoldForDuration: 0.5)
    XCTAssertTrue(
      waitUntil(timeout: 10) { self.chambersFirst != wasFirst }, "The dropped group didn't take the other's place")

    openChats()
    XCTAssertNotEqual(chambersFirst, wasFirst, "The groups' order didn't last past a relaunch")

    // oxlint-disable-next-line visor/comments -- the demo's chats barely outrun the screen
    // The demo's chats run only a little past the screen, so the list has little room to move.
    XCTAssertGreaterThan(scrolled(from: chambers), 20, "The list didn't scroll under a swipe from the header")
  }

  func testPinsAChatAndLeavesArchivedInOneTap() throws {
    openChats()

    let row = app.buttons.matching(NSPredicate(format: "label CONTAINS 'TEST-429'")).firstMatch

    XCTAssertTrue(hittable(row, timeout: 10))
    row.press(forDuration: 1.5)
    XCTAssertTrue(app.buttons["Pin"].firstMatch.waitForExistence(timeout: 5), "Holding a chat offered no Pin")
    app.buttons["Pin"].firstMatch.tap()

    let archived = app.staticTexts["Archived"].firstMatch

    XCTAssertTrue(reveal(archived), "The list has no Archived")
    archived.tap()
    XCTAssertTrue(app.navigationBars["Archived"].waitForExistence(timeout: 5))
    app.navigationBars["Archived"].buttons.firstMatch.tap()
    XCTAssertTrue(
      app.navigationBars["Archived"].waitForNonExistence(timeout: 5), "One tap on Back didn't leave Archived")

    app.tabBars.buttons["Home"].tap()
    app.buttons["Sidebar"].firstMatch.tap()

    let pinned = app.buttons.matching(NSPredicate(format: "label CONTAINS 'TEST-429'")).firstMatch

    XCTAssertTrue(hittable(pinned), "The slide-out doesn't list the pinned chat")
    pinned.press(forDuration: 1.2)
    XCTAssertTrue(app.buttons["Unpin"].firstMatch.waitForExistence(timeout: 5), "The slide-out's chat isn't pinned")
    app.buttons["Unpin"].firstMatch.tap()
  }
}
