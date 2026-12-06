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

  func testDragsAProjectGroupOntoAnother() throws {
    try requireWritableDemo()
    openChats()

    let wasFirst = chambersFirst
    let (moving, target) = wasFirst ? (chambers, turrets) : (turrets, chambers)

    moving.coordinate(withNormalizedOffset: CGVector(dx: 0.3, dy: 0.5))
      .press(
        forDuration: 1, thenDragTo: target.coordinate(withNormalizedOffset: CGVector(dx: 0.3, dy: 0.5)),
        withVelocity: .slow, thenHoldForDuration: 0.5)

    XCTAssertTrue(
      waitUntil(timeout: 10) { self.chambersFirst != wasFirst }, "The dropped group didn't take the other's place")
    shot("chats-project-moved")

    openChats()
    XCTAssertNotEqual(chambersFirst, wasFirst)
  }

  // oxlint-disable-next-line visor/comments
  /// A tap on a header folds its group, and a swipe from it scrolls the list. The demo's chats run only a little
  /// past the screen, so the list has little room to move.
  func testFoldsAndScrollsFromAProjectHeader() throws {
    openChats()

    chambers.tap()
    XCTAssertTrue(waitUntil(chambers, "value == 'Folded'"), "A tap didn't fold the group")
    chambers.tap()
    XCTAssertTrue(waitUntil(chambers, "value == 'Open'"), "A second tap didn't open the group")

    XCTAssertGreaterThan(scrolled(from: chambers), 20, "The list didn't scroll under a swipe from the header")
  }

  func testRenamesAChatInASheet() throws {
    openChats()
    changelog.press(forDuration: 1.2)
    app.buttons["Rename"].firstMatch.tap()

    let field = app.textFields["Title"].firstMatch
    let rename = app.buttons["Rename"].firstMatch

    XCTAssertTrue(field.waitForExistence(timeout: 5), "The rename sheet didn't open")
    XCTAssertTrue((field.value as? String)?.contains("changelog") == true, "The field didn't hold the chat's title")
    XCTAssertFalse(app.staticTexts["Leave it empty for the name Rex gave it."].exists)
    shot("chat-rename-sheet")

    field.typeText(String(repeating: XCUIKeyboardKey.delete.rawValue, count: 80))
    XCTAssertTrue(waitUntil(rename, "isEnabled == false"), "An empty title could be saved")

    app.buttons["Cancel"].firstMatch.tap()
    XCTAssertTrue(field.waitForNonExistence(timeout: 5))
  }

  func testArchivedGoesBackInOneTap() {
    openChats()

    let archived = app.staticTexts["Archived"].firstMatch

    for _ in 0..<4 where !archived.isHittable { app.swipeUp() }
    archived.tap()
    XCTAssertTrue(app.navigationBars["Archived"].waitForExistence(timeout: 5))

    app.navigationBars["Archived"].buttons.firstMatch.tap()
    XCTAssertTrue(
      app.navigationBars["Archived"].waitForNonExistence(timeout: 5), "One tap on Back didn't leave Archived")
  }

  private var changelog: XCUIElement {
    app.buttons.matching(NSPredicate(format: "label CONTAINS 'changelog'")).firstMatch
  }

  func testHoldingAHeaderWithoutMovingStillEdits() throws {
    openChats()

    chambers.press(forDuration: 1)
    XCTAssertTrue(app.navigationBars["Edit project"].waitForExistence(timeout: 5))
  }
}
