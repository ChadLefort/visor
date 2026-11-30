import XCTest

final class CalendarTests: DemoTestCase {
  // oxlint-disable-next-line visor/comments
  // A pinch over the whole screen would land a finger on the tab bar, so it goes over something on screen.
  private func pinch(_ scale: CGFloat) {
    let today = app.buttons.matching(
      NSPredicate(format: "label == %@", Date.now.formatted(date: .complete, time: .omitted)))
    let hour = app.staticTexts.matching(NSPredicate(format: "label IN %@", ["9a", "10a", "11a", "12p", "1p", "2p"]))
    let event = app.buttons.matching(NSPredicate(format: "label CONTAINS 'Chamber review'"))
    let target = (today.allElementsBoundByIndex + event.allElementsBoundByIndex + hour.allElementsBoundByIndex)
      .first(where: onScreen)

    target?.pinch(withScale: scale, velocity: scale < 1 ? -3 : 3)
  }

  private func onScreen(_ element: XCUIElement) -> Bool {
    let frame = element.frame

    return element.exists && !frame.isEmpty && app.frame.contains(CGPoint(x: frame.midX, y: frame.midY))
      && element.isHittable
  }

  func testCalendar() throws {
    visit("visor://calendar", ["-calendarScope", "month"])

    let event = app.buttons.matching(NSPredicate(format: "label CONTAINS 'Chamber review'")).firstMatch
    let period = app.descendants(matching: .any)["calendar-period"].firstMatch
    let month = app.buttons[Date.now.formatted(.dateTime.month(.wide).year())]
    let today = app.buttons.matching(
      NSPredicate(format: "label == %@", Date.now.formatted(date: .complete, time: .omitted)))

    XCTAssertTrue(period.waitForExistence(timeout: 15))
    XCTAssertTrue(event.waitForExistence(timeout: 15))

    for _ in 0..<3 where !month.exists {
      pinch(0.4)
      _ = month.waitForExistence(timeout: 2)
    }

    XCTAssertTrue(month.exists, "Pinching in never reached the year")
    shot("calendar-year")
    month.tap()
    XCTAssertTrue(event.waitForExistence(timeout: 15), "The month doesn't list today's events")
    shot("calendar-month")
    let shownToday = { today.allElementsBoundByIndex.first(where: self.onScreen) }

    shownToday()?.tap()
    shownToday()?.tap()
    wait(for: [expectation(for: NSPredicate(format: "label CONTAINS 'Today'"), evaluatedWith: period)], timeout: 5)
    XCTAssertTrue(event.waitForExistence(timeout: 10), "The day doesn't show today's events")
    shot("calendar-day")
    pinch(0.4)
    XCTAssertTrue(period.label.contains(" to "), "Pinching in on a day didn't open its week")
    XCTAssertTrue(event.waitForExistence(timeout: 10), "The week doesn't show today's events")
    shot("calendar-week")

    let shown = period.label

    app.swipeRight()
    wait(for: [expectation(for: NSPredicate(format: "label != %@", shown), evaluatedWith: period)], timeout: 5)
    XCTAssertTrue(app.navigationBars["Calendar"].exists, "Swiping back a week left the calendar")
    app.buttons["calendar-today"].tap()
    wait(for: [expectation(for: NSPredicate(format: "label == %@", shown), evaluatedWith: period)], timeout: 5)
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
        timeout: 10), "The calendar doesn't show the new event")
    shot("calendar-saved")
  }
}
