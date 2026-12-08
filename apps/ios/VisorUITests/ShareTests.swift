import XCTest

final class ShareTests: DemoTestCase {
  // oxlint-disable-next-line visor/comments
  /// Shares a page from Safari into Visor through the share extension, which reads the sign-in the
  /// app left in the app group.
  func testShareFromSafari() throws {
    app.launch()
    XCTAssertTrue(app.staticTexts["Needs you"].waitForExistence(timeout: 15))

    let safari = XCUIApplication(bundleIdentifier: "com.apple.mobilesafari")

    let share = safari.buttons["Share"].firstMatch
    let pageMenu = safari.buttons["Page Menu"].firstMatch

    safari.open(try XCTUnwrap(URL(string: Demo.server)))
    XCTAssertTrue(safari.wait(for: .runningForeground, timeout: 10))

    if !share.waitForExistence(timeout: 10) {
      XCTAssertTrue(pageMenu.waitForExistence(timeout: 5), safari.debugDescription)
      pageMenu.tap()
    }

    XCTAssertTrue(share.waitForExistence(timeout: 10), safari.debugDescription)
    share.tap()

    let visor = safari.staticTexts.matching(NSPredicate(format: "identifier == 'cellTitleLabel' AND label == 'Visor'"))
      .firstMatch

    XCTAssertTrue(visor.waitForExistence(timeout: 10), safari.debugDescription)
    shot("share-sheet")
    visor.tap()

    let task = safari.descendants(matching: .any)["share-task"]

    XCTAssertTrue(hittable(task, timeout: 15), safari.debugDescription)
    task.tap()
    task.typeText("Summarize this page")
    shot("share-compose")
    safari.descendants(matching: .any)["share-start"].firstMatch.tap()
    XCTAssertTrue(
      safari.descendants(matching: .any)["share-started"].waitForExistence(timeout: 20), safari.debugDescription)
    shot("share-started")
  }
}
