import XCTest

final class NavigationTests: DemoTestCase {
  func testNavigation() throws {
    app.launch()
    XCTAssertTrue(app.staticTexts["Needs you"].waitForExistence(timeout: 15))
    XCTAssertFalse(app.buttons["composer-field"].exists)

    let mascot = app.buttons["mascot-button"]

    XCTAssertEqual(app.buttons.matching(NSPredicate(format: "label == 'Visor'")).count, 0)
    XCTAssertEqual(mascot.label, "Ask Visor")
    shot("nav-home")

    for tab in ["Chats", "Work", "Terminal"] {
      app.tabBars.buttons[tab].tap()
      XCTAssertTrue(waitUntil(app.tabBars.buttons[tab], "isSelected == true"))
      XCTAssertTrue(mascot.isHittable)
    }

    mascot.tap()
    XCTAssertTrue(app.keyboards.firstMatch.waitForExistence(timeout: 5))
    XCTAssertTrue(app.buttons["Send"].exists)
    XCTAssertTrue(app.tabBars.buttons["Terminal"].isSelected)
    shot("nav-terminal-composer")
    app.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.3))
      .press(forDuration: 0.05, thenDragTo: app.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.6)))
    XCTAssertTrue(app.buttons["Send"].waitForNonExistence(timeout: 5))

    app.tabBars.buttons["Home"].tap()
    XCTAssertTrue(app.staticTexts["Needs you"].waitForExistence(timeout: 5))

    mascot.press(forDuration: 1.5)
    XCTAssertTrue(app.buttons["Close"].waitForExistence(timeout: 5))
    shot("nav-mascot")
    app.buttons["Close"].tap()
    XCTAssertTrue(app.staticTexts["Needs you"].waitForExistence(timeout: 5))
    XCTAssertTrue(app.tabBars.buttons["Home"].isSelected)

    let usage = app.buttons.matching(NSPredicate(format: "label BEGINSWITH 'Usage'")).firstMatch

    XCTAssertTrue(hittable(usage))
    shot("nav-home-usage")
    usage.tap()
    XCTAssertTrue(app.navigationBars["Account limits"].waitForExistence(timeout: 5))
    app.buttons["Close"].firstMatch.tap()
    XCTAssertTrue(app.navigationBars["Account limits"].waitForNonExistence(timeout: 5))

    app.buttons["Sidebar"].firstMatch.tap()
    XCTAssertTrue(hittable(app.buttons["place-todos"]))
    shot("nav-slide-out")
    app.buttons["place-todos"].tap()
    XCTAssertTrue(app.navigationBars["Todos"].waitForExistence(timeout: 5))

    app.tabBars.buttons["Chats"].tap()
    XCTAssertTrue(app.navigationBars["Chats"].waitForExistence(timeout: 5))
    app.tabBars.buttons["Home"].tap()
    XCTAssertTrue(app.navigationBars["Todos"].waitForExistence(timeout: 5))
    app.navigationBars.buttons.firstMatch.tap()

    opensNewChatFromChatsAndGoTo()
    swapsATabInSettings()
    try linksPickTheirTabs()
  }

  private func opensNewChatFromChatsAndGoTo() {
    app.tabBars.buttons["Chats"].tap()
    app.buttons["New chat"].firstMatch.tap()
    XCTAssertTrue(app.keyboards.firstMatch.waitForExistence(timeout: 5))
    XCTAssertTrue(app.tabBars.buttons["Chats"].isSelected)
    shot("nav-new-chat")
    app.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.3)).tap()
    XCTAssertTrue(app.buttons["Send"].waitForNonExistence(timeout: 5))

    pullForGoTo()

    let newChat = app.buttons
      .matching(NSPredicate(format: "label BEGINSWITH 'New chat' AND NOT (label CONTAINS ' in ')")).firstMatch

    XCTAssertTrue(newChat.waitForExistence(timeout: 5))
    newChat.tap()
    XCTAssertTrue(app.buttons["Send"].waitForExistence(timeout: 5))
    XCTAssertTrue(app.keyboards.firstMatch.waitForExistence(timeout: 5))
    shot("nav-palette-new-chat")
    app.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.3)).tap()
    XCTAssertTrue(app.buttons["Send"].waitForNonExistence(timeout: 5))

    app.tabBars.buttons["Chats"].tap()
    app.coordinate(withNormalizedOffset: CGVector(dx: 0.01, dy: 0.5))
      .press(forDuration: 0.1, thenDragTo: app.coordinate(withNormalizedOffset: CGVector(dx: 0.8, dy: 0.5)))
    XCTAssertTrue(app.buttons["place-todos"].waitForExistence(timeout: 5))
    XCTAssertTrue(app.buttons["place-todos"].isHittable)
    app.coordinate(withNormalizedOffset: CGVector(dx: 0.95, dy: 0.5)).tap()
    XCTAssertTrue(waitUntil(app.buttons["place-todos"], "isHittable == false"), "The slide-out didn't close")
    app.tabBars.buttons["Home"].tap()
  }

  private func swapsATabInSettings() {
    let sidebar = app.buttons["Sidebar"].firstMatch

    XCTAssertTrue(hittable(sidebar))
    sidebar.tap()

    let settings = app.buttons.matching(NSPredicate(format: "label CONTAINS 'Settings'")).firstMatch

    XCTAssertTrue(hittable(settings))
    settings.tap()
    XCTAssertTrue(app.navigationBars["Settings"].waitForExistence(timeout: 5))
    // Home stays under Settings while the slide-out closes and Settings slides in; a swipe then scrolls Home.
    XCTAssertTrue(app.buttons["Sidebar"].firstMatch.waitForNonExistence(timeout: 5))

    let navigation = app.staticTexts["Navigation"].firstMatch

    for _ in 0..<3 where !(navigation.exists && navigation.isHittable) { app.swipeUp() }

    navigation.tap()
    XCTAssertTrue(app.navigationBars["Navigation"].waitForExistence(timeout: 5))
    shot("nav-settings")

    app.buttons["Add GitHub to the tab bar"].firstMatch.tap()
    XCTAssertTrue(app.tabBars.buttons["GitHub"].waitForExistence(timeout: 5))
    XCTAssertFalse(app.tabBars.buttons["Terminal"].exists)
    shot("nav-settings-swapped")
    app.tabBars.buttons["GitHub"].tap()
    XCTAssertTrue(app.navigationBars["GitHub"].waitForExistence(timeout: 5))
    shot("nav-github-tab")
    app.tabBars.buttons["Home"].tap()

    let reset = app.buttons["Put the navigation back"].firstMatch

    for _ in 0..<3 where !(reset.exists && reset.isHittable) { app.swipeUp() }

    reset.tap()
    XCTAssertTrue(app.tabBars.buttons["Terminal"].waitForExistence(timeout: 5))
  }

  private func linksPickTheirTabs() throws {
    app.open(try XCTUnwrap(URL(string: "visor://needs")))
    XCTAssertTrue(app.navigationBars["Needs you"].waitForExistence(timeout: 10), "visor://needs isn't titled Needs you")
    app.open(try XCTUnwrap(URL(string: "visor://github")))
    XCTAssertTrue(app.navigationBars["GitHub"].waitForExistence(timeout: 5))
    XCTAssertTrue(app.tabBars.buttons["Home"].isSelected, "A link to a place without a tab left Home")
    shot("nav-link-github")
    app.open(try XCTUnwrap(URL(string: "visor://chats")))
    XCTAssertTrue(waitUntil(app.tabBars.buttons["Chats"], "isSelected == true"), "visor://chats didn't pick Chats")
    shot("nav-link-chats")
    app.open(try XCTUnwrap(URL(string: "visor://search")))
    XCTAssertTrue(app.searchFields.firstMatch.waitForExistence(timeout: 5), "visor://search didn't open Go to")
    shot("nav-go-to")
  }
}
