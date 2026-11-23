import XCTest

/// The demo's Enrichment Center: a client that signs in with a cookie, loads root-relative assets
/// and lays out wider on a desktop.
final class SitesTests: DemoTestCase {
  private var page: XCUIElement { app.webViews.firstMatch }

  private func text(_ label: String) -> XCUIElement {
    page.staticTexts.matching(NSPredicate(format: "label == %@", label)).firstMatch
  }

  func testSignsInAndSwitchesToTheDesktopLayout() {
    visit("visor://browser")

    let site = app.buttons.matching(NSPredicate(format: "label BEGINSWITH 'Enrichment Center'")).firstMatch

    XCTAssertTrue(site.waitForExistence(timeout: 20))
    shot("sites-list")
    site.tap()

    let logOn = page.buttons["Log on"]

    XCTAssertTrue(logOn.waitForExistence(timeout: 15))
    logOn.tap()
    XCTAssertTrue(text("Chamber board").waitForExistence(timeout: 15))
    XCTAssertTrue(waitUntil { self.reading("Cookie").contains("chamber-session=chell") })
    shot("sites-phone")

    app.buttons["Desktop"].tap()
    XCTAssertTrue(waitUntil(timeout: 15) { (Int(self.reading("Width")) ?? 0) >= 1000 })
    shot("sites-desktop")
  }

  // The address field and the pill take an address the demo's Visor lists, without its scheme, and
  // open it through the site's own address; New opens a running site from its list.
  func testTypesAnAddressThenEditsItFromThePill() throws {
    visit("visor://browser")

    let site = app.buttons.matching(NSPredicate(format: "label BEGINSWITH 'Enrichment Center'")).firstMatch

    XCTAssertTrue(site.waitForExistence(timeout: 20))

    let local = try XCTUnwrap(site.label.firstMatch(of: /localhost:\d+/)).output
    let field = app.textFields["Address"]

    field.tap()
    field.typeText("\(local)/login\n")

    let logOn = page.buttons["Log on"]

    XCTAssertTrue(logOn.waitForExistence(timeout: 15))
    logOn.tap()
    XCTAssertTrue(text("Chamber board").waitForExistence(timeout: 15))

    app.buttons.matching(NSPredicate(format: "label BEGINSWITH 'Address'")).firstMatch.tap()

    let pill = app.textFields["site-address"]

    XCTAssertTrue(pill.waitForExistence(timeout: 5))
    pill.typeText("\(local)/logout\n")
    XCTAssertTrue(page.buttons["Log on"].waitForExistence(timeout: 15))
    shot("sites-typed")

    app.buttons["More"].tap()
    app.buttons["New"].tap()
    XCTAssertTrue(app.textFields["site-address"].waitForExistence(timeout: 5))

    let row = app.buttons.matching(NSPredicate(format: "label BEGINSWITH 'Enrichment Center'")).firstMatch

    XCTAssertTrue(row.waitForExistence(timeout: 10))
    shot("sites-new")
    row.tap()
    XCTAssertTrue(page.buttons["Log on"].waitForExistence(timeout: 15))
  }

  // The page writes what it read under a heading of its own.
  private func reading(_ heading: String) -> String {
    let labels = page.staticTexts.allElementsBoundByIndex.map { $0.label }

    return labels.firstIndex(of: heading).flatMap { labels.indices.contains($0 + 1) ? labels[$0 + 1] : nil } ?? ""
  }
}
