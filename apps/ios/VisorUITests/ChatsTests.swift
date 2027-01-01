import VisorKit
import XCTest

final class ChatsTests: DemoTestCase {
  func testPinsAChatAndLeavesArchivedInOneTap() throws {
    visit(.chats)

    let row = app.buttons.matching(NSPredicate(format: "label CONTAINS 'release plan'")).firstMatch

    XCTAssertTrue(row.waitForExistence(timeout: 10), "Chats lists no chat about the release plan")
    XCTAssertTrue(reveal(row))
    row.press(forDuration: 1.5)
    XCTAssertTrue(app.buttons["Pin"].firstMatch.waitForExistence(timeout: 5), "Holding a chat offered no Pin")
    shot("chat-held")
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

    let pinned = app.buttons.matching(NSPredicate(format: "label CONTAINS 'release plan'")).firstMatch

    XCTAssertTrue(hittable(pinned), "The slide-out doesn't list the pinned chat")
    pinned.press(forDuration: 1.2)
    XCTAssertTrue(app.buttons["Unpin"].firstMatch.waitForExistence(timeout: 5), "The slide-out's chat isn't pinned")
    app.buttons["Unpin"].firstMatch.tap()
  }
}
