import VisorKit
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

    let start: SettingsSnapshot = try await DemoAPI.get("/api/settings")

    // oxlint-disable-next-line visor/comments -- demos are shared within a test shard
    // Demos are shared within a shard, so a failed run still leaves both settings as it found them.
    addTeardownBlock {
      let now: SettingsSnapshot = try await DemoAPI.get("/api/settings")

      guard now.settings != start.settings else { return }

      let _: SettingsSnapshot = try await DemoAPI.put(
        "/api/settings", SettingsUpdate(settings: start.settings, revision: now.revision))
    }

    visit("visor://settings")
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
