import VisorKit
import XCTest

final class CalendarTests: DemoTestCase {
  func testAddsAnEventTheCalendarShows() {
    visit(.calendar)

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

  func testSwipingAnEditorAwayAsksOnlyAfterAChange() {
    visit(.calendar)

    let add = app.buttons["New event"].firstMatch

    XCTAssertTrue(add.waitForExistence(timeout: 15))
    swipeAwayAsksOnlyAfterAChange(app.navigationBars["New event"], title: app.textFields["Title"].firstMatch) {
      add.tap()
    }

    visit(.todos)

    let todo = app.buttons.matching(NSPredicate(format: "label BEGINSWITH 'Collect ideas'")).firstMatch

    XCTAssertTrue(todo.waitForExistence(timeout: 15))
    swipeAwayAsksOnlyAfterAChange(
      app.navigationBars["Todo"],
      title: app.descendants(matching: .any).matching(NSPredicate(format: "value BEGINSWITH 'Collect ideas'"))
        .firstMatch
    ) { todo.tap() }
    XCTAssertTrue(todo.label.hasPrefix("Collect ideas for the next iteration"), "Discarding kept the change")
  }

  private func swipeAwayAsksOnlyAfterAChange(_ sheet: XCUIElement, title: XCUIElement, open: () -> Void) {
    let discard = app.buttons["Discard changes"].firstMatch

    open()
    XCTAssertTrue(sheet.waitForExistence(timeout: 5))
    swipeAway(sheet)
    XCTAssertTrue(sheet.waitForNonExistence(timeout: 5), "An unchanged editor didn't close")

    open()
    XCTAssertTrue(title.waitForExistence(timeout: 5))
    title.tap()
    app.typeText("Cake")
    swipeAway(sheet)
    XCTAssertTrue(discard.waitForExistence(timeout: 5), "Swiping changes away didn't ask first")
    discard.tap()
    XCTAssertTrue(sheet.waitForNonExistence(timeout: 5), "Discarding didn't close the editor")
  }

  private func swipeAway(_ sheet: XCUIElement) {
    let bar = sheet.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.3))

    bar.press(
      forDuration: 0.05, thenDragTo: app.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.98)),
      withVelocity: .fast, thenHoldForDuration: 0)
  }

  func testHidesACalendarOnEveryDevice() async throws {
    struct Listed: Decodable {
      struct Calendar: Decodable {
        let key: String
        let name: String
        let hidden: Bool
      }

      let calendars: [Calendar]
      let newEvents: String
    }

    try await restoresSettings()

    visit(.settings)
    XCTAssertTrue(app.navigationBars["Settings"].waitForExistence(timeout: 15))

    let row = app.staticTexts["Calendars"].firstMatch

    XCTAssertTrue(reveal(row), "Settings has no Calendars")
    row.tap()
    XCTAssertTrue(app.navigationBars["Calendars"].waitForExistence(timeout: 5))

    let onCall = app.switches["On-call"].firstMatch

    XCTAssertTrue(reveal(onCall), "Calendars lists no On-call")
    XCTAssertTrue(
      waitUntil(onCall, "isEnabled == true AND value == '1'", timeout: 30), "On-call never became switchable")
    onCall.switches.firstMatch.tap()
    XCTAssertTrue(waitUntil(onCall, "value == '0'", timeout: 10), "On-call never switched off")

    let hidden: Listed = try await DemoAPI.get("/api/calendar/calendars")

    XCTAssertEqual(hidden.calendars.first { $0.name == "On-call" }?.hidden, true, "The server didn't hide On-call")

    let newEvents = app.buttons["new-event-calendar"].firstMatch

    app.swipeDown()
    XCTAssertTrue(hittable(newEvents), "Calendars has no New events go to")
    newEvents.tap()

    let agent = app.buttons["Visor agent"].firstMatch

    XCTAssertTrue(agent.waitForExistence(timeout: 5), "New events go to doesn't offer Visor agent")
    agent.tap()
    XCTAssertTrue(
      waitUntil(newEvents, "label CONTAINS 'Visor agent' OR value CONTAINS 'Visor agent'", timeout: 10),
      "New events never went to Visor agent")

    let chosen: Listed = try await DemoAPI.get("/api/calendar/calendars")

    XCTAssertEqual(chosen.newEvents, chosen.calendars.first { $0.name == "Visor agent" }?.key)
    shot("settings-calendars")
  }
}
