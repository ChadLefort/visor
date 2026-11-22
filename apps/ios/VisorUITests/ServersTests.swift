import XCTest

final class ServersTests: DemoTestCase {
  func testServers() {
    app.launch()
    XCTAssertTrue(app.buttons["Sidebar"].firstMatch.waitForExistence(timeout: 15))
    app.buttons["Sidebar"].firstMatch.tap()

    let servers = app.buttons["place-servers"]

    // The slide-out draws its rows as they scroll in.
    for _ in 0..<3 where !(servers.exists && servers.isHittable) { app.collectionViews.firstMatch.swipeUp() }

    servers.tap()
    XCTAssertTrue(app.navigationBars["Servers"].waitForExistence(timeout: 5))
    XCTAssertTrue(labelled("Loading servers").waitForNonExistence(timeout: 15))
    shot("servers-list")

    let system = app.buttons.matching(NSPredicate(format: "label BEGINSWITH 'atlas'")).firstMatch

    XCTAssertTrue(system.waitForExistence(timeout: 5))
    system.tap()
    XCTAssertTrue(
      app.navigationBars.matching(NSPredicate(format: "identifier BEGINSWITH 'atlas'")).firstMatch.waitForExistence(
        timeout: 5))
    XCTAssertTrue(labelled("Loading ").waitForNonExistence(timeout: 15))
    shot("servers-detail")

    let day = app.buttons["24h"].firstMatch

    day.tap()
    XCTAssertTrue(waitUntil(day, "isSelected == true"))
    shot("servers-detail-day")
  }
}
