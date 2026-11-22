import XCTest

final class SettingsTests: DemoTestCase {
  func testSettingsAndBot() {
    app.launchArguments += ["-VisorOpen", "visor://settings"]
    app.launch()
    XCTAssertTrue(app.navigationBars["Settings"].waitForExistence(timeout: 15))
    shot("tour-settings")

    for row in ["Appearance", "Persona", "Heartbeat", "Crons", "Connectors"] {
      let cell = app.buttons[row].firstMatch.exists ? app.buttons[row].firstMatch : app.staticTexts[row].firstMatch

      XCTAssertTrue(cell.waitForExistence(timeout: 3), "Settings has no \(row)")

      if !cell.isHittable { app.swipeUp() }

      cell.tap()
      XCTAssertTrue(app.navigationBars[row].waitForExistence(timeout: 5))
      shot("tour-\(row.lowercased())")
      app.navigationBars.buttons.firstMatch.tap()
      XCTAssertTrue(app.navigationBars["Settings"].waitForExistence(timeout: 5))
    }
  }

  func testSettingsPages() {
    for row in ["Persona", "Heartbeat", "Crons", "Connectors"] {
      visit("visor://settings")
      XCTAssertTrue(app.navigationBars["Settings"].waitForExistence(timeout: 15))
      shot("settings-root")

      let cell = app.staticTexts[row].firstMatch

      for _ in 0..<3 where !(cell.exists && cell.isHittable) { app.swipeUp() }

      XCTAssertTrue(cell.waitForExistence(timeout: 4), "Settings has no \(row)")
      cell.tap()
      XCTAssertTrue(app.navigationBars[row].waitForExistence(timeout: 5))
      XCTAssertTrue(labelled("Loading").waitForNonExistence(timeout: 15), "\(row) never loaded")
      shot("settings-\(row.lowercased())")
    }
  }
}
