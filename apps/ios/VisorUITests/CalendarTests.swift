import XCTest

final class CalendarTests: DemoTestCase {
  func testCalendar() throws {
    visit("visor://calendar")

    let event = app.buttons.matching(NSPredicate(format: "label CONTAINS 'Chamber review'")).firstMatch

    XCTAssertTrue(event.waitForExistence(timeout: 15))
    shot("calendar-agenda")
    event.tap()
    XCTAssertTrue(app.navigationBars["Event"].waitForExistence(timeout: 5))
    shot("calendar-event")
    app.buttons["Close"].firstMatch.tap()
    XCTAssertTrue(app.navigationBars["Event"].waitForNonExistence(timeout: 5))
    try requireWritableDemo()

    let add = app.buttons["New event"].firstMatch

    XCTAssertTrue(add.waitForExistence(timeout: 5))
    add.tap()
    XCTAssertTrue(app.navigationBars["New event"].waitForExistence(timeout: 5))
    app.textFields["Title"].firstMatch.tap()
    app.typeText("Turret calibration")
    shot("calendar-new")
    app.buttons["Save"].firstMatch.tap()
    XCTAssertTrue(
      app.buttons.matching(NSPredicate(format: "label CONTAINS 'Turret calibration'")).firstMatch.waitForExistence(
        timeout: 10), "The agenda doesn't show the new event")
    shot("calendar-saved")
  }
}
