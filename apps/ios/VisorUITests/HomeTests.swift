import XCTest

final class HomeTests: DemoTestCase {
  func testHomeAndChats() {
    app.launch()
    XCTAssertTrue(app.staticTexts["Needs you"].waitForExistence(timeout: 15))
    shot("tour-home")

    app.buttons["Sidebar"].firstMatch.tap()
    XCTAssertTrue(hittable(app.buttons["place-todos"]))
    shot("tour-sidebar")
    app.coordinate(withNormalizedOffset: CGVector(dx: 0.95, dy: 0.5)).tap()

    let todos = app.buttons["place-todos"]

    XCTAssertTrue(waitUntil { !todos.exists || !todos.isHittable }, "The sidebar never closed")
    app.tabBars.buttons["Chats"].tap()
    XCTAssertTrue(app.navigationBars["Chats"].waitForExistence(timeout: 5))
    shot("tour-chats")
  }

  func testHomeCards() throws {
    app.launch()
    XCTAssertTrue(app.staticTexts["Needs you"].waitForExistence(timeout: 15))
    shot("home-cards-default")
    customizeHome()
    shot("home-customize")
    try requireWritableDemo()

    for kind in ["clock", "working", "weather", "server", "containers"] {
      let add = app.buttons["add-\(kind)"].firstMatch

      for _ in 0..<3 where !add.isHittable { app.swipeUp() }

      XCTAssertTrue(
        waitUntil(add, "isEnabled == true AND isHittable == true"), "Customize Home can't add a \(kind) card")
      add.tap()
    }

    app.swipeDown()
    app.swipeDown()
    shot("home-customize-added")

    leaveCustomizeHome()

    var seen: Set<String> = []

    for index in 1...4 {
      shot("home-cards-\(index)")

      for title in ["Clock", "Working", "Weather", "Busiest containers"] where app.staticTexts[title].exists {
        seen.insert(title)
      }

      app.swipeUp()
    }

    XCTAssertEqual(seen, ["Clock", "Working", "Weather", "Busiest containers"], "Home doesn't show the added cards")

    customizeHome()

    let reset = app.buttons["Put back the default cards"].firstMatch

    for _ in 0..<5 where !reset.isHittable { app.swipeUp() }

    reset.tap()
  }

  func testWeatherCards() throws {
    try requireWritableDemo()
    app.launchArguments += ["-VisorFakeForecast", "YES"]
    app.launch()
    XCTAssertTrue(app.staticTexts["Needs you"].waitForExistence(timeout: 15))
    customizeHome()

    for shows in ["Now", "Hours", "Days"] {
      let add = app.buttons["add-weather"].firstMatch

      for _ in 0..<3 where !add.isHittable { app.swipeUp() }

      add.tap()

      guard shows != "Now" else { continue }

      app.swipeDown()
      app.swipeDown()

      let menus = app.buttons.matching(identifier: "weather-shows")
      let menu = menus.element(boundBy: menus.count - 1)

      XCTAssertTrue(menu.waitForExistence(timeout: 3), "The new weather card has no Shows menu")
      menu.tap()
      app.buttons[shows].firstMatch.tap()
    }

    leaveCustomizeHome()

    for index in 1...3 {
      app.swipeUp()
      shot("weather-\(index)")
    }

    customizeHome()

    let reset = app.buttons["Put back the default cards"].firstMatch

    for _ in 0..<5 where !reset.isHittable { app.swipeUp() }

    reset.tap()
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
      try requireWritableDemo()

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
