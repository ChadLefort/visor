import XCTest

/// The demo's Enrichment Center: a client that signs in with a cookie, loads root-relative assets,
/// calls its API at a `.localhost` address only its mirror reaches, and lays out wider on a desktop.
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
    XCTAssertTrue(waitUntil { self.reading("API") == "Chamber 01, Chamber 04, Chamber 07" }, reading("API"))
    shot("sites-phone")

    // The bar names the page and its host; the layouts are in its menu.
    XCTAssertTrue(
      app.navigationBars.buttons.matching(NSPredicate(format: "label BEGINSWITH 'Address '")).firstMatch.exists)
    app.buttons["More"].tap()
    app.buttons["Desktop"].tap()
    // A laptop's window, which the page measures as its own width.
    XCTAssertTrue(waitUntil(timeout: 15) { self.reading("Width") == "1440" }, "The page measured \(reading("Width"))")
    shot("sites-desktop")
  }

  // A site opened from the list loads on the one ticket its fresh address carries. The mirror turns
  // away an address carrying two, as the app once made by adding the fresh ticket to the listed one.
  func testOpensAListedSiteOnOneTicket() {
    visit("visor://browser")

    let site = app.buttons.matching(NSPredicate(format: "label BEGINSWITH 'Enrichment Center'")).firstMatch

    XCTAssertTrue(site.waitForExistence(timeout: 20))
    site.tap()

    XCTAssertTrue(page.buttons["Log on"].waitForExistence(timeout: 15))
    XCTAssertFalse(
      app.descendants(matching: .any).matching(NSPredicate(format: "label BEGINSWITH 'Page problem'")).firstMatch
        .exists)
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

  // The bar is the app's glass over the page as it scrolls under, a white page and a dark one, in the
  // dark theme and a light one.
  func testBarIsGlassOverWhiteAndDarkPages() {
    // Light first, so the app ends on its usual theme and icon for the tests after.
    for theme in ["github-light", nil] {
      visit("visor://browser", theme.map { ["-themeOverride", $0] } ?? [])
      // The note follows the page's first load, well after launch.
      dismissIconNote(timeout: 15)

      let site = app.buttons.matching(NSPredicate(format: "label BEGINSWITH 'Enrichment Center'")).firstMatch

      XCTAssertTrue(site.waitForExistence(timeout: 20))
      site.tap()
      XCTAssertTrue(page.buttons["Log on"].waitForExistence(timeout: 15))
      app.swipeUp(velocity: .slow)
      shot("browser-glass-\(theme ?? "dark")-white-page")

      page.links["Observation deck"].tap()
      XCTAssertTrue(page.staticTexts["The lights are dimmed for testing."].waitForExistence(timeout: 15))
      shot("browser-glass-\(theme ?? "dark")-dark-page")

      app.buttons.matching(NSPredicate(format: "label BEGINSWITH 'Address'")).firstMatch.tap()
      XCTAssertTrue(app.textFields["site-address"].waitForExistence(timeout: 5))
      shot("browser-glass-\(theme ?? "dark")-address")
    }
  }

  // The list's + opens a blank page with the address field up and focused, as New does in a page:
  // typing goes straight in, with no tap on the field first.
  func testNewPageFromTheListTakesAnAddressAtOnce() {
    visit("visor://browser")

    let site = app.buttons.matching(NSPredicate(format: "label BEGINSWITH 'Enrichment Center'")).firstMatch

    XCTAssertTrue(site.waitForExistence(timeout: 20))

    // The row's label ends with the site's own address, like `localhost:57369`.
    let local = try? XCTUnwrap(site.label.components(separatedBy: ", ").last)

    app.buttons["New page"].tap()

    let field = app.textFields["site-address"]

    XCTAssertTrue(field.waitForExistence(timeout: 5))
    shot("sites-new-page")
    field.typeText("\(local ?? "")/login\n")
    XCTAssertTrue(page.buttons["Log on"].waitForExistence(timeout: 15))
  }

  // The page writes what it read under a heading of its own.
  private func reading(_ heading: String) -> String {
    let labels = page.staticTexts.allElementsBoundByIndex.map { $0.label }

    return labels.firstIndex(of: heading).flatMap { labels.indices.contains($0 + 1) ? labels[$0 + 1] : nil } ?? ""
  }
}
