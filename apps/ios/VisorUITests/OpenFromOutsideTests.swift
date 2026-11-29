import XCTest

/// A chat opened from outside the app shows its composer where the tab bar was, as one opened in the
/// app does.
final class OpenFromOutsideTests: DemoTestCase {
  func testANotificationOpensTheChatAlone() {
    app.launchArguments += ["-VisorNotifyDemo", "TEST-428"]
    app.launch()

    let allow = springboard.alerts.buttons["Allow"].firstMatch

    if allow.waitForExistence(timeout: 5) { allow.tap() }

    XCTAssertTrue(app.staticTexts["Needs you"].waitForExistence(timeout: 15))
    XCUIDevice.shared.press(.home)

    let notice = springboard.descendants(matching: .any)
      .matching(NSPredicate(format: "label CONTAINS 'TEST-428 replied'")).firstMatch

    XCTAssertTrue(notice.waitForExistence(timeout: 15), "The reply's notice never came")
    notice.tap()
    showsTheChatAlone("outside-notification")
  }

  func testTheLiveActivityOpensTheChatAlone() throws {
    app.launch()
    XCTAssertTrue(app.staticTexts["Needs you"].waitForExistence(timeout: 15))
    XCUIDevice.shared.press(.home)
    app.open(try XCTUnwrap(URL(string: "visor://chat/TEST-428")))
    showsTheChatAlone("outside-live-activity")
  }

  private func showsTheChatAlone(_ name: String) {
    XCTAssertTrue(app.buttons["composer-field"].waitForExistence(timeout: 15))
    XCTAssertTrue(app.tabBars.firstMatch.waitForNonExistence(timeout: 5), "The tab bar shows under the chat")
    XCTAssertTrue(app.buttons["mascot-button"].waitForNonExistence(timeout: 5))
    shot(name)
    app.navigationBars.buttons.firstMatch.tap()
    XCTAssertTrue(app.tabBars.firstMatch.waitForExistence(timeout: 5), "The tab bar didn't come back")
  }
}
