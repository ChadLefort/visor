import XCTest

final class HomeTests: DemoTestCase {
  func testHomeAndChats() {
    app.launch()
    XCTAssertTrue(app.staticTexts["Needs you"].waitForExistence(timeout: 15))
    shot("tour-home")

    app.buttons["Sidebar"].firstMatch.tap()
    XCTAssertTrue(hittable(app.buttons["place-todos"]))
    shot("tour-sidebar")
    // The slide-out has no button to close it, so a tap on Home beside it does.
    app.coordinate(withNormalizedOffset: CGVector(dx: 0.95, dy: 0.5)).tap()
    app.tabBars.buttons["Chats"].tap()
    XCTAssertTrue(app.navigationBars["Chats"].waitForExistence(timeout: 5))
    shot("tour-chats")
  }

  func testHomeCards() {
    app.launch()
    XCTAssertTrue(app.staticTexts["Needs you"].waitForExistence(timeout: 15))
    shot("home-cards-default")

    let customize = app.buttons["Customize Home"].firstMatch

    for _ in 0..<4 where !customize.isHittable { app.swipeUp() }

    XCTAssertTrue(customize.waitForExistence(timeout: 5))
    customize.tap()
    XCTAssertTrue(app.navigationBars["Customize Home"].waitForExistence(timeout: 5))
    shot("home-customize")

    for kind in ["clock", "working", "weather", "server", "containers"] {
      let add = app.buttons["add-\(kind)"].firstMatch

      for _ in 0..<3 where !add.isHittable { app.swipeUp() }

      if add.isEnabled, add.isHittable { add.tap() }
    }

    app.swipeDown()
    app.swipeDown()
    shot("home-customize-added")

    app.navigationBars.buttons.firstMatch.tap()
    XCTAssertTrue(app.staticTexts["Needs you"].waitForExistence(timeout: 5))

    for index in 1...4 {
      shot("home-cards-\(index)")
      app.swipeUp()
    }

    // Put Home back as the demo had it, for the other tests.
    for _ in 0..<4 where !customize.isHittable { app.swipeUp() }

    customize.tap()

    let reset = app.buttons["Put back the default cards"].firstMatch

    for _ in 0..<5 where !reset.isHittable { app.swipeUp() }

    reset.tap()
  }

  func testWeatherCards() {
    app.launchArguments += ["-VisorFakeForecast", "YES"]
    app.launch()
    XCTAssertTrue(app.staticTexts["Needs you"].waitForExistence(timeout: 15))

    let customize = app.buttons["Customize Home"].firstMatch

    for _ in 0..<4 where !customize.isHittable { app.swipeUp() }

    customize.tap()
    XCTAssertTrue(app.navigationBars["Customize Home"].waitForExistence(timeout: 5))

    // Three weather cards: the weather now, the hours and the days.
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

    app.navigationBars.buttons.firstMatch.tap()
    XCTAssertTrue(app.staticTexts["Needs you"].waitForExistence(timeout: 5))

    for index in 1...3 {
      app.swipeUp()
      shot("weather-\(index)")
    }

    for _ in 0..<4 where !customize.isHittable { app.swipeUp() }

    customize.tap()

    let reset = app.buttons["Put back the default cards"].firstMatch

    for _ in 0..<5 where !reset.isHittable { app.swipeUp() }

    reset.tap()
  }

  /// The running bar above Home's tab bar: one run opens its conversation, several open the list of
  /// them all. It shows only while the demo has something running.
  func testRunningBar() {
    app.launch()
    XCTAssertTrue(app.staticTexts["Needs you"].waitForExistence(timeout: 15))

    let bar = app.otherElements["running-accessory"]

    // Two chats of the demo's own, which run while its scripted model answers.
    if !bar.waitForExistence(timeout: 5) {
      for ask in ["Draft this week's changelog", "Look over the chamber board"] {
        app.buttons["sentinel-button"].tap()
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
    bar.tap()

    if app.navigationBars.matching(NSPredicate(format: "identifier ENDSWITH ' running'")).firstMatch
      .waitForExistence(timeout: 3)
    {
      XCTAssertTrue(
        app.buttons.matching(NSPredicate(format: "label == 'Stop'")).firstMatch.waitForExistence(timeout: 3))
      shot("running-sheet")
      app.cells.firstMatch.tap()
    }

    XCTAssertTrue(app.buttons["composer-field"].waitForExistence(timeout: 10))
    shot("running-opened")
  }
}
