import XCTest

final class HomeTests: DemoTestCase {
  func testHomeCards() throws {
    app.launchArguments += ["-VisorFakeForecast", "YES"]
    app.launch()
    XCTAssertTrue(app.staticTexts["Needs you"].waitForExistence(timeout: 15))
    shot("home-cards-default")
    customizeHome()
    shot("home-customize")

    addCard("weather")

    for shows in ["Hours", "Days"] { addWeather(showing: shows) }

    for kind in ["clock", "working", "server", "containers"] { addCard(kind) }

    app.swipeDown()
    app.swipeDown()
    shot("home-customize-added")

    leaveCustomizeHome()

    let added: Set = ["Clock", "Working", "Weather", "Busiest containers", "Weather · Hours", "Weather · Days"]
    var seen: Set<String> = []

    for index in 1...8 where seen != added {
      shot("home-cards-\(index)")

      for title in added where app.staticTexts[title].exists { seen.insert(title) }

      app.swipeUp()
    }

    XCTAssertEqual(seen, added, "Home doesn't show the added cards")

    customizeHome()

    let reset = app.buttons["Put back the default cards"].firstMatch

    for _ in 0..<5 where !reset.isHittable { app.swipeUp() }

    reset.tap()
  }

  private func addCard(_ kind: String) {
    let button = app.buttons["add-\(kind)"].firstMatch

    for _ in 0..<3 where !button.isHittable { app.swipeUp() }

    XCTAssertTrue(
      waitUntil(button, "isEnabled == true AND isHittable == true"), "Customize Home can't add a \(kind) card")
    button.tap()
  }

  private func addWeather(showing shows: String) {
    addCard("weather")
    app.swipeDown()
    app.swipeDown()

    let menus = app.buttons.matching(identifier: "weather-shows")
    let menu = menus.element(boundBy: menus.count - 1)

    XCTAssertTrue(menu.waitForExistence(timeout: 3), "The new weather card has no Shows menu")
    menu.tap()
    app.buttons[shows].firstMatch.tap()
  }

  private func customizeHome() {
    app.buttons["Sidebar"].firstMatch.tap()

    let settings = app.buttons.matching(NSPredicate(format: "label CONTAINS 'Settings'")).firstMatch

    XCTAssertTrue(hittable(settings))
    settings.tap()
    XCTAssertTrue(app.navigationBars["Settings"].waitForExistence(timeout: 5))
    // Home stays under Settings while the slide-out closes and Settings slides in; a swipe then scrolls Home.
    XCTAssertTrue(app.buttons["Sidebar"].firstMatch.waitForNonExistence(timeout: 5))

    let home = app.buttons.matching(NSPredicate(format: "label BEGINSWITH 'Home' AND label CONTAINS 'cards'"))
      .firstMatch

    XCTAssertTrue(reveal(home), "Settings has no Home")
    home.tap()
    XCTAssertTrue(app.navigationBars["Customize Home"].waitForExistence(timeout: 5))
  }

  private func leaveCustomizeHome() {
    app.navigationBars["Customize Home"].buttons.firstMatch.tap()
    XCTAssertTrue(app.navigationBars["Settings"].waitForExistence(timeout: 5))
    app.navigationBars["Settings"].buttons.firstMatch.tap()
    XCTAssertTrue(app.staticTexts["Needs you"].waitForExistence(timeout: 5))
  }

  func testRunningBar() throws {
    app.launch()
    XCTAssertTrue(app.staticTexts["Needs you"].waitForExistence(timeout: 15))

    let bar = app.otherElements["running-accessory"]

    if !bar.waitForExistence(timeout: 5) {
      for ask in [
        "Look over the chamber board and take your time.", "Look over the sign-in page and take your time.",
      ] {
        app.buttons["mascot-button"].tap()
        XCTAssertTrue(app.keyboards.firstMatch.waitForExistence(timeout: 5))
        app.typeText(ask)
        app.buttons["Send"].firstMatch.tap()
        XCTAssertTrue(app.navigationBars.buttons.firstMatch.waitForExistence(timeout: 10))
        app.navigationBars.buttons.firstMatch.tap()
        XCTAssertTrue(app.staticTexts["Needs you"].waitForExistence(timeout: 5))
      }
    }

    XCTAssertTrue(bar.waitForExistence(timeout: 5), "Nothing is running in the demo")
    shot("running-bar")

    let several = !bar.buttons["Stop"].exists

    bar.tap()

    if several {
      XCTAssertTrue(
        app.navigationBars.matching(NSPredicate(format: "identifier ENDSWITH ' running'")).firstMatch
          .waitForExistence(timeout: 3), "Several runs opened no list of them")
      XCTAssertTrue(
        app.buttons.matching(NSPredicate(format: "label == 'Stop'")).firstMatch.waitForExistence(timeout: 3))
      shot("running-sheet")

      // The slide-out keeps its own rows off screen, so the sheet's is the one that can be tapped.
      let run = try XCTUnwrap(app.cells.allElementsBoundByIndex.first { $0.isHittable }, "The list has no runs")

      run.tap()
    }

    XCTAssertTrue(app.buttons["composer-field"].waitForExistence(timeout: 10))
    shot("running-opened")
  }
}
