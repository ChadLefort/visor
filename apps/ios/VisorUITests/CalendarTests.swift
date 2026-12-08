import XCTest

final class CalendarTests: DemoTestCase {
  func testAddsAnEventTheCalendarShows() {
    visit("visor://calendar")

    let add = app.buttons["New event"].firstMatch

    XCTAssertTrue(app.descendants(matching: .any)["calendar-period"].firstMatch.waitForExistence(timeout: 15))
    XCTAssertTrue(add.waitForExistence(timeout: 5))
    add.tap()
    XCTAssertTrue(app.navigationBars["New event"].waitForExistence(timeout: 5))
    app.textFields["Title"].firstMatch.tap()
    app.typeText("Turret calibration")
    shot("calendar-new")
    app.buttons["Save"].firstMatch.tap()
    XCTAssertTrue(
      app.buttons.matching(NSPredicate(format: "label CONTAINS 'Turret calibration'")).firstMatch.waitForExistence(
        timeout: 10), "The calendar doesn't show the new event")
    shot("calendar-saved")
  }
}
