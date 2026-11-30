import XCTest

final class CalendarTests: DemoTestCase {
  func testCalendar() throws {
    visit("visor://calendar")

    let event = app.buttons.matching(NSPredicate(format: "label CONTAINS 'Chamber review'")).firstMatch

    XCTAssertTrue(app.buttons["Week"].waitForExistence(timeout: 15))
    app.buttons["Week"].tap()
    XCTAssertTrue(event.waitForExistence(timeout: 15))
    shot("calendar-week")
    app.buttons["Month"].tap()
    XCTAssertTrue(event.waitForExistence(timeout: 10), "The month doesn't list today's events")
    shot("calendar-month")
    app.buttons["Day"].tap()
    XCTAssertTrue(event.waitForExistence(timeout: 10), "The day doesn't list today's events")

    let period = app.staticTexts["calendar-period"]
    let today = period.label

    app.swipeRight()
    wait(for: [expectation(for: NSPredicate(format: "label != %@", today), evaluatedWith: period)], timeout: 5)
    XCTAssertTrue(app.navigationBars["Calendar"].exists, "Swiping back a day left the calendar")
    app.swipeLeft()
    wait(for: [expectation(for: NSPredicate(format: "label == %@", today), evaluatedWith: period)], timeout: 5)
    app.swipeLeft()
    wait(for: [expectation(for: NSPredicate(format: "label != %@", today), evaluatedWith: period)], timeout: 5)
    app.buttons["Today"].tap()
    wait(for: [expectation(for: NSPredicate(format: "label == %@", today), evaluatedWith: period)], timeout: 5)
    event.tap()
    XCTAssertTrue(app.navigationBars["Event"].waitForExistence(timeout: 5))
    shot("calendar-event")
    app.buttons["Close"].firstMatch.tap()
    XCTAssertTrue(app.navigationBars["Event"].waitForNonExistence(timeout: 5))

    let edge = app.coordinate(withNormalizedOffset: CGVector(dx: 0.01, dy: 0.6))

    edge.press(forDuration: 0.05, thenDragTo: app.coordinate(withNormalizedOffset: CGVector(dx: 0.9, dy: 0.6)))
    XCTAssertTrue(app.navigationBars["Calendar"].waitForNonExistence(timeout: 5), "The back swipe went to the pager")
    visit("visor://calendar")
    XCTAssertTrue(event.waitForExistence(timeout: 15))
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
