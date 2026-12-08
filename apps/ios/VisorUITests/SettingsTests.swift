import XCTest

final class SettingsTests: DemoTestCase {
  func testConnectorsLoad() {
    visit("visor://settings")
    XCTAssertTrue(app.navigationBars["Settings"].waitForExistence(timeout: 15))

    let connectors = app.staticTexts["Connectors"].firstMatch

    XCTAssertTrue(reveal(connectors), "Settings has no Connectors")
    connectors.tap()
    XCTAssertTrue(app.navigationBars["Connectors"].waitForExistence(timeout: 5))
    XCTAssertTrue(labelled("Loading").waitForNonExistence(timeout: 15), "Connectors never loaded")
    shot("settings-connectors")
  }
}
