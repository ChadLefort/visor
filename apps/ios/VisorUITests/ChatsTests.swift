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

  func testHoldingAHeaderWithoutMovingStillEdits() throws {
    openChats()

    chambers.press(forDuration: 1)
    XCTAssertTrue(app.navigationBars["Edit project"].waitForExistence(timeout: 5))
  }
}
