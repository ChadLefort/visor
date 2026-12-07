import XCTest

final class SettingsTests: DemoTestCase {
  func testSettingsPages() {
    visit("visor://settings")
    XCTAssertTrue(app.navigationBars["Settings"].waitForExistence(timeout: 15))
    shot("settings-root")

    for row in ["Appearance", "Persona", "Heartbeat", "Crons", "Connectors"] {
      let cell = app.staticTexts[row].firstMatch

      for _ in 0..<3 where !(cell.exists && cell.isHittable) { app.swipeUp() }

      XCTAssertTrue(hittable(cell), "Settings has no \(row)")
      cell.tap()
      XCTAssertTrue(app.navigationBars[row].waitForExistence(timeout: 5))
      XCTAssertTrue(labelled("Loading").waitForNonExistence(timeout: 15), "\(row) never loaded")
      shot("settings-\(row.lowercased())")
      app.navigationBars[row].buttons.firstMatch.tap()
      XCTAssertTrue(app.navigationBars[row].waitForNonExistence(timeout: 5), "Back didn't leave \(row)")
    }
  }
}
