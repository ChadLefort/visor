import XCTest

final class SitesTests: DemoTestCase {
  // oxlint-disable-next-line visor/comments
  /// The layout and size a phone picks stay in its defaults, so a test that reads the first one says it.
  private static let standardScreen = ["-siteScreen", "1440x900"]
  private static let phoneLayout = ["-siteLayout", "phone"]
  private var page: XCUIElement { app.webViews.firstMatch }

  private func text(_ label: String) -> XCUIElement {
    page.staticTexts.matching(NSPredicate(format: "label == %@", label)).firstMatch
  }

  func testSignsInAndSwitchesToTheDesktopLayout() {
    visit("visor://browser", Self.standardScreen)

    let site = app.buttons.matching(NSPredicate(format: "label BEGINSWITH 'Enrichment Center'")).firstMatch

    XCTAssertTrue(site.waitForExistence(timeout: 20))
    shot("sites-list")
    site.tap()
    pick("Phone")

    let logOn = page.buttons["Log on"]

    XCTAssertTrue(logOn.waitForExistence(timeout: 15))
    logOn.tap()
    XCTAssertTrue(text("Chamber board").waitForExistence(timeout: 15))
    XCTAssertTrue(waitUntil { self.reading("Cookie").contains("chamber-session=chell") })
    XCTAssertTrue(waitUntil { self.reading("API") == "Chamber 01, Chamber 04, Chamber 07" }, reading("API"))
    shot("sites-phone")

    XCTAssertTrue(
      app.navigationBars.buttons.matching(NSPredicate(format: "label BEGINSWITH 'Address '")).firstMatch.exists)
    app.buttons["More"].tap()
    app.buttons["Desktop"].tap()
    XCTAssertTrue(waitUntil(timeout: 15) { self.reading("Width") == "1440" }, "The page measured \(reading("Width"))")
    XCTAssertEqual(reading("Height"), "900")
    shot("sites-desktop")

    app.navigationBars.buttons.firstMatch.tap()
    XCTAssertTrue(site.waitForExistence(timeout: 10))
    site.tap()
    XCTAssertTrue(waitUntil(timeout: 15) { self.reading("Width") == "1440" }, "It reopened \(reading("Width")) wide")

    pick("Phone")
    XCTAssertTrue(waitUntil(timeout: 15) { !["", "1440"].contains(self.reading("Width")) }, "Phone stayed 1440 wide")
  }

  func testZoomsIntoADesktopScreenAndScrollsPastItsEdge() {
    visit("visor://browser", Self.phoneLayout)

    let site = app.buttons.matching(NSPredicate(format: "label BEGINSWITH 'Enrichment Center'")).firstMatch

    XCTAssertTrue(site.waitForExistence(timeout: 20))
    site.tap()
    XCTAssertTrue(page.buttons["Log on"].waitForExistence(timeout: 15))
    page.buttons["Log on"].tap()
    XCTAssertTrue(text("Chamber board").waitForExistence(timeout: 15))
    pick("Desktop")
    pick("1920 × 1080")
    XCTAssertTrue(waitUntil(timeout: 15) { self.reading("Width") == "1920" }, "The page measured \(reading("Width"))")
    XCTAssertEqual(reading("Height"), "1080")

    let whole = page.frame
    let fit = app.buttons["Fit"]

    XCTAssertLessThan(whole.width, app.frame.width + 1)
    XCTAssertFalse(fit.exists)
    page.doubleTap()
    XCTAssertTrue(fit.waitForExistence(timeout: 5))
    XCTAssertTrue(waitUntil { abs(self.page.frame.width - 1920) < 1 }, "The screen showed \(page.frame.width) wide")
    shot("sites-desktop-zoomed")

    let left = app.coordinate(withNormalizedOffset: CGVector(dx: 0.1, dy: 0.5))

    for _ in 0..<4 { left.press(forDuration: 0.05, thenDragTo: left.withOffset(CGVector(dx: 320, dy: 0))) }
    XCTAssertTrue(fit.exists, "A drag across the zoomed screen went back")

    let high = app.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.3))
    let low = app.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.85))

    high.press(forDuration: 0.05, thenDragTo: high.withOffset(CGVector(dx: 0, dy: 500)))
    XCTAssertEqual(reading("Scrolled"), "0")

    let top = page.frame.minY

    low.press(forDuration: 0.05, thenDragTo: low.withOffset(CGVector(dx: 0, dy: -600)))
    XCTAssertLessThan(page.frame.minY, top - 1, "The screen didn't move before the page")
    XCTAssertTrue(
      waitUntil { (Int(self.reading("Scrolled")) ?? 0) > 0 }, "The page didn't scroll past the screen's edge")

    fit.tap()
    XCTAssertTrue(fit.waitForNonExistence(timeout: 5))
    XCTAssertTrue(waitUntil { abs(self.page.frame.width - whole.width) < 1 }, "Fit showed \(page.frame.width) wide")

    pick("1440 × 900")
    XCTAssertTrue(waitUntil(timeout: 15) { self.reading("Width") == "1440" }, "The page measured \(reading("Width"))")

    page.doubleTap()
    XCTAssertTrue(fit.waitForExistence(timeout: 5))
    app.navigationBars.buttons.firstMatch.tap()
    XCTAssertTrue(page.waitForNonExistence(timeout: 10))
    app.coordinate(withNormalizedOffset: CGVector(dx: 0.01, dy: 0.5))
      .press(forDuration: 0.05, thenDragTo: app.coordinate(withNormalizedOffset: CGVector(dx: 0.8, dy: 0.5)))
    XCTAssertTrue(site.waitForNonExistence(timeout: 5), "Swiping back stayed off after leaving a zoomed screen")
  }

  func testTypesAnAddressThenEditsItFromThePill() throws {
    visit("visor://browser")

    let site = app.buttons.matching(NSPredicate(format: "label BEGINSWITH 'Enrichment Center'")).firstMatch

    XCTAssertTrue(site.waitForExistence(timeout: 20))

    let local = try XCTUnwrap(site.label.firstMatch(of: /localhost:\d+/)).output

    app.buttons["New page"].tap()

    let field = app.textFields["site-address"]

    XCTAssertTrue(field.waitForExistence(timeout: 5))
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

  func testNewPageFromTheListTakesAnAddressAtOnce() throws {
    visit("visor://browser")

    let site = app.buttons.matching(NSPredicate(format: "label BEGINSWITH 'Enrichment Center'")).firstMatch

    XCTAssertTrue(site.waitForExistence(timeout: 20))

    // The row's label ends with the site's own address, like `localhost:57369`.
    let local = try XCTUnwrap(site.label.components(separatedBy: ", ").last)

    app.buttons["New page"].tap()

    let field = app.textFields["site-address"]

    XCTAssertTrue(field.waitForExistence(timeout: 5))
    shot("sites-new-page")
    field.typeText("\(local)/login\n")
    XCTAssertTrue(page.buttons["Log on"].waitForExistence(timeout: 15))
  }

  func testListLoadsAsAGhostAndNeverShowsAnAPIOrAnotherVisor() throws {
    visit("visor://browser", ["-VisorHold", "3"])

    XCTAssertTrue(labelled("Loading sites").waitForExistence(timeout: 10))
    XCTAssertFalse(app.staticTexts["Recently open"].exists)
    shot("browser-list-loading")

    XCTAssertTrue(row("Enrichment Center").waitForExistence(timeout: 30))
    XCTAssertFalse(row("Chamber API").exists)
    shot("browser-list-loaded")

    open(Demo.server)
    XCTAssertTrue(waitUntil(timeout: 20) { self.page.staticTexts.count > 0 })
    app.navigationBars.buttons.firstMatch.tap()

    XCTAssertTrue(row("Enrichment Center").waitForExistence(timeout: 10))
    XCTAssertTrue(row("Visor").waitForNonExistence(timeout: 5), "The list shows this Visor")
    XCTAssertTrue(
      row(try XCTUnwrap(URL(string: Demo.server)?.host())).waitForNonExistence(timeout: 5), "The list shows this Visor")
  }

  func testRemovesSitesOpenedLately() {
    visit("visor://browser")
    XCTAssertTrue(row("Enrichment Center").waitForExistence(timeout: 30))

    open("http://localhost:9/")
    app.navigationBars.buttons.firstMatch.tap()

    let recent = row("localhost")

    XCTAssertTrue(recent.waitForExistence(timeout: 10))
    recent.swipeLeft()
    shot("browser-list-swipe")
    app.buttons["Remove"].tap()
    XCTAssertTrue(waitUntil { !recent.exists })

    open("http://localhost:9/")
    app.navigationBars.buttons.firstMatch.tap()
    XCTAssertTrue(recent.waitForExistence(timeout: 10))

    let header = app.buttons["Clear"]
    let headerFrame = header.frame

    header.tap()

    let clears = app.buttons.matching(NSPredicate(format: "label == 'Clear'"))
    let confirm = { clears.allElementsBoundByIndex.first { $0.frame != headerFrame } }

    XCTAssertTrue(waitUntil { confirm()?.isHittable == true })
    shot("browser-list-clear")
    confirm()?.tap()
    XCTAssertTrue(waitUntil { !recent.exists })
  }

  private func pick(_ item: String) {
    app.buttons["More"].tap()

    let choice = app.buttons[item]

    XCTAssertTrue(choice.waitForExistence(timeout: 5))
    choice.tap()
  }

  private func row(_ title: String) -> XCUIElement {
    app.scrollViews.buttons.matching(NSPredicate(format: "label BEGINSWITH %@", "\(title),")).firstMatch
  }

  private func open(_ address: String) {
    app.buttons["New page"].tap()

    let field = app.textFields["site-address"]

    XCTAssertTrue(field.waitForExistence(timeout: 5))
    field.typeText("\(address)\n")
    XCTAssertTrue(field.waitForNonExistence(timeout: 10))
  }

  private func reading(_ heading: String) -> String {
    let labels = page.staticTexts.allElementsBoundByIndex.map { $0.label }

    return labels.firstIndex(of: heading).flatMap { labels.indices.contains($0 + 1) ? labels[$0 + 1] : nil } ?? ""
  }
}
