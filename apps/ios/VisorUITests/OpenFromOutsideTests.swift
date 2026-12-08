import XCTest

final class OpenFromOutsideTests: DemoTestCase {
  func testANotificationOpensTheChatAlone() {
    app.launchArguments += ["-VisorNotifyDemo", "TEST-428"]
    app.launch()

    let allow = springboard.alerts.buttons["Allow"].firstMatch
    let ready = app.staticTexts["notify-ready"]

    XCTAssertTrue(waitUntil(timeout: 30) { ready.exists || allow.exists }, "The app never asked to notify")
    if !ready.exists { allow.tap() }
    XCTAssertTrue(ready.waitForExistence(timeout: 15), "Notifications never turned on")

    XCTAssertTrue(app.staticTexts["Needs you"].waitForExistence(timeout: 15))
    XCUIDevice.shared.press(.home)

    let notice = springboard.descendants(matching: .any)
      .matching(NSPredicate(format: "label CONTAINS 'TEST-428 replied'")).firstMatch

    XCTAssertTrue(notice.waitForExistence(timeout: 15), "The reply's notice never came")
    notice.tap()
    showsTheChatAlone()
  }

  func testAnOutsideLinkOpensTheChatAlone() throws {
    app.launch()
    XCTAssertTrue(app.staticTexts["Needs you"].waitForExistence(timeout: 15))
    XCUIDevice.shared.press(.home)
    app.open(try XCTUnwrap(URL(string: "visor://chat/TEST-428")))
    showsTheChatAlone()
  }

  private func showsTheChatAlone() {
    XCTAssertTrue(app.buttons["composer-field"].waitForExistence(timeout: 15))
    XCTAssertTrue(app.tabBars.firstMatch.waitForNonExistence(timeout: 5), "The tab bar shows under the chat")
    XCTAssertTrue(app.buttons["mascot-button"].waitForNonExistence(timeout: 5))
    app.navigationBars.buttons.firstMatch.tap()
    XCTAssertTrue(app.tabBars.firstMatch.waitForExistence(timeout: 5), "The tab bar didn't come back")
  }
}
