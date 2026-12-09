import XCTest

final class ServersTests: DemoTestCase {
  func testNoticeOpensItsSystem() {
    visit("visor://servers")
    XCTAssertTrue(labelled("Loading servers").waitForNonExistence(timeout: 15))

    let notice = app.buttons["atlas's disk is 81% full: 206 of 254 GB."].firstMatch

    XCTAssertTrue(notice.waitForExistence(timeout: 10), "Servers shows no warning for atlas's disk")
    notice.tap()
    XCTAssertTrue(
      app.navigationBars.matching(NSPredicate(format: "identifier BEGINSWITH 'atlas'")).firstMatch
        .waitForExistence(timeout: 5), "The warning didn't open atlas")
  }
}
