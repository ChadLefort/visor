import XCTest

final class NavigationTests: DemoTestCase {
  /// The tab bar, Sentinel beside it, the slide-out with the places that aren't tabs, links that
  /// pick a tab, and Settings, Navigation swapping a place into the tab bar and back.
  func testNavigation() {
    app.launch()
    XCTAssertTrue(app.staticTexts["Needs you"].waitForExistence(timeout: 15))
    XCTAssertFalse(app.buttons["composer-field"].exists)

    let sentinel = app.buttons["sentinel-button"]

    // One element for Sentinel's slot: the button, not the tab under it.
    XCTAssertEqual(app.buttons.matching(NSPredicate(format: "label == 'Sentinel'")).count, 0)
    XCTAssertEqual(sentinel.label, "Ask Visor")
    shot("nav-home")

    for tab in ["Chats", "Work", "Terminal"] {
      app.tabBars.buttons[tab].tap()
      XCTAssertTrue(waitUntil(app.tabBars.buttons[tab], "isSelected == true"))
      XCTAssertTrue(sentinel.isHittable)
    }

    // A tap on Sentinel's button opens the new chat composer over the tab shown, and a swipe down puts it away.
    sentinel.tap()
    XCTAssertTrue(app.keyboards.firstMatch.waitForExistence(timeout: 5))
    XCTAssertTrue(app.buttons["Send"].exists)
    XCTAssertTrue(app.tabBars.buttons["Terminal"].isSelected)
    shot("nav-terminal-composer")
    app.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.3))
      .press(forDuration: 0.05, thenDragTo: app.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.6)))
    XCTAssertTrue(app.buttons["Send"].waitForNonExistence(timeout: 5))

    app.tabBars.buttons["Home"].tap()
    XCTAssertTrue(app.staticTexts["Needs you"].waitForExistence(timeout: 5))

    // Holding it opens Sentinel and leaves Home's tab picked.
    sentinel.press(forDuration: 1.5)
    XCTAssertTrue(app.buttons["Close"].waitForExistence(timeout: 5))
    shot("nav-sentinel")
    app.buttons["Close"].tap()
    XCTAssertTrue(app.staticTexts["Needs you"].waitForExistence(timeout: 5))
    XCTAssertTrue(app.tabBars.buttons["Home"].isSelected)

    // Home's usage ring opens the account limits.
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

    // Each tab keeps its own stack.
    app.tabBars.buttons["Chats"].tap()
    XCTAssertTrue(app.navigationBars["Chats"].waitForExistence(timeout: 5))
    app.tabBars.buttons["Home"].tap()
    XCTAssertTrue(app.navigationBars["Todos"].waitForExistence(timeout: 5))
    app.navigationBars.buttons.firstMatch.tap()

    opensNewChatFromChatsAndGoTo()
    swapsATabInSettings()
  }

  /// A link to a tab's place picks that tab; any other opens on the tab shown.
  func testLinksPickTabs() {
    visit("visor://chats")
    XCTAssertTrue(waitUntil(app.tabBars.buttons["Chats"], "isSelected == true", timeout: 15))
    shot("nav-link-chats")
    visit("visor://github")
    XCTAssertTrue(app.navigationBars["GitHub"].waitForExistence(timeout: 15))
    XCTAssertTrue(app.tabBars.buttons["Home"].isSelected)
    shot("nav-link-github")
    visit("visor://search")
    XCTAssertTrue(app.searchFields.firstMatch.waitForExistence(timeout: 15))
    shot("nav-go-to")
  }

  func testPaletteFromALink() {
    app.launchArguments += ["-VisorOpen", "visor://search"]
    app.launch()
    XCTAssertTrue(app.searchFields.firstMatch.waitForExistence(timeout: 15))
    shot("palette-link")
  }

  func testTitles() {
    for (link, title, name) in [
      ("visor://needs", "Needs you", "titles-needs"), ("visor://chats", "Chats", "titles-chats"),
      ("visor://settings", "Settings", "titles-settings"),
    ] {
      visit(link)
      XCTAssertTrue(app.navigationBars[title].waitForExistence(timeout: 15), "\(link) isn't titled \(title)")
      shot(name)
    }
  }

  private func opensNewChatFromChatsAndGoTo() {
    // Chats' New chat opens the composer over Chats, and a tap outside it puts it away.
    app.tabBars.buttons["Chats"].tap()
    app.buttons["New chat"].firstMatch.tap()
    XCTAssertTrue(app.keyboards.firstMatch.waitForExistence(timeout: 5))
    XCTAssertTrue(app.tabBars.buttons["Chats"].isSelected)
    shot("nav-new-chat")
    app.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.3)).tap()
    XCTAssertTrue(app.buttons["Send"].waitForNonExistence(timeout: 5))

    // Go to's New chat opens it too.
    app.buttons["palette"].firstMatch.tap()

    // In the palette's list, not Chats' own New chat under it.
    let newChat = app.collectionViews.buttons
      .matching(NSPredicate(format: "label BEGINSWITH 'New chat' AND NOT (label CONTAINS ' in ')")).firstMatch

    XCTAssertTrue(newChat.waitForExistence(timeout: 5))
    newChat.tap()
    XCTAssertTrue(app.buttons["Send"].waitForExistence(timeout: 5))
    XCTAssertTrue(app.keyboards.firstMatch.waitForExistence(timeout: 5))
    shot("nav-palette-new-chat")
    app.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.3)).tap()
    XCTAssertTrue(app.buttons["Send"].waitForNonExistence(timeout: 5))

    // A swipe from the edge of a tab's first screen pulls the slide-out too.
    app.tabBars.buttons["Chats"].tap()
    app.coordinate(withNormalizedOffset: CGVector(dx: 0.01, dy: 0.5))
      .press(forDuration: 0.1, thenDragTo: app.coordinate(withNormalizedOffset: CGVector(dx: 0.8, dy: 0.5)))
    XCTAssertTrue(app.buttons["place-todos"].waitForExistence(timeout: 5))
    XCTAssertTrue(app.buttons["place-todos"].isHittable)
    app.coordinate(withNormalizedOffset: CGVector(dx: 0.95, dy: 0.5)).tap()
    app.tabBars.buttons["Home"].tap()
  }

  /// Customize Home and Navigation in Settings, swapping a place into the tab bar and back.
  private func swapsATabInSettings() {
    app.buttons["Sidebar"].firstMatch.tap()

    let settings = app.buttons.matching(NSPredicate(format: "label CONTAINS 'Settings'")).firstMatch

    XCTAssertTrue(hittable(settings))
    settings.tap()
    XCTAssertTrue(app.navigationBars["Settings"].waitForExistence(timeout: 5))
    // Home stays under Settings while the slide-out closes and Settings slides in; a swipe then scrolls Home.
    XCTAssertTrue(app.buttons["Sidebar"].firstMatch.waitForNonExistence(timeout: 5))

    // Customize Home lives in Settings, on its Home row; the tab bar has a Home too.
    let home = app.buttons.matching(NSPredicate(format: "label BEGINSWITH 'Home' AND label CONTAINS 'cards'"))
      .firstMatch

    XCTAssertTrue(reveal(home), "Settings has no Home")
    home.tap()
    XCTAssertTrue(app.navigationBars["Customize Home"].waitForExistence(timeout: 5))
    app.navigationBars["Customize Home"].buttons.firstMatch.tap()
    XCTAssertTrue(app.navigationBars["Settings"].waitForExistence(timeout: 5))

    let navigation = app.staticTexts["Navigation"].firstMatch

    for _ in 0..<3 where !(navigation.exists && navigation.isHittable) { app.swipeUp() }

    navigation.tap()
    XCTAssertTrue(app.navigationBars["Navigation"].waitForExistence(timeout: 5))
    shot("nav-settings")

    // GitHub takes the last tab's place, then everything goes back for the other tours.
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
}
