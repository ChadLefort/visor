import XCTest

final class HomeTests: DemoTestCase {
  func testRunningBar() async throws {
    for ask in ["Look over the chamber board and take your time.", "Look over the sign-in page and take your time."] {
      _ = try await startChat(ask)
    }

    app.launch()
    XCTAssertTrue(app.staticTexts["Needs you"].waitForExistence(timeout: 15))

    let bar = app.otherElements["running-accessory"]

    XCTAssertTrue(bar.waitForExistence(timeout: 10), "Two chats run but Home shows no running bar")
    XCTAssertTrue(bar.buttons["Stop"].waitForNonExistence(timeout: 10), "Two runs show as one")
    shot("running-bar")
    bar.tap()
    XCTAssertTrue(
      app.navigationBars.matching(NSPredicate(format: "identifier ENDSWITH ' running'")).firstMatch
        .waitForExistence(timeout: 3), "Several runs opened no list of them")
    XCTAssertTrue(app.buttons.matching(NSPredicate(format: "label == 'Stop'")).firstMatch.waitForExistence(timeout: 3))
    shot("running-sheet")

    // oxlint-disable-next-line visor/comments
    // The slide-out keeps its own rows off screen, so the sheet's is the one that can be tapped.
    let run = try XCTUnwrap(app.cells.allElementsBoundByIndex.first { $0.isHittable }, "The list has no runs")

    run.tap()
    XCTAssertTrue(app.buttons["composer-field"].waitForExistence(timeout: 10))
    shot("running-opened")
  }
}
